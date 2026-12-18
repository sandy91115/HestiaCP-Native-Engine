import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { Job } from 'bullmq';
import type { HestiaTemplate, RuntimeKind, StackType } from '@deploymgr/shared';
import { BrokerClientService } from '../broker/broker-client.service';
import { CryptoService } from '../common/crypto.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { GitHubService } from '../github/github.service';
import { ProjectsService } from '../projects/projects.service';
import { DeploymentLogsService } from './deployment-logs.service';
import { DEPLOYMENTS_QUEUE, type DeployJobData } from './deployments.service';

@Injectable()
@Processor(DEPLOYMENTS_QUEUE, {
  concurrency: Number(process.env['DEPLOY_CONCURRENCY'] ?? 2),
})
export class DeploymentsProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(DeploymentsProcessor.name);
  private readonly buildMemoryMb: number;
  private readonly buildTimeoutMs: number;
  private readonly keepReleases: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly broker: BrokerClientService,
    private readonly crypto: CryptoService,
    private readonly projects: ProjectsService,
    private readonly github: GitHubService,
    private readonly logs: DeploymentLogsService,
    private readonly config: ConfigService,
  ) {
    super();
    this.buildMemoryMb = Number(this.config.get<string>('DEPLOY_BUILD_MEMORY_MB') ?? 1536);
    this.buildTimeoutMs = Number(this.config.get<string>('DEPLOY_BUILD_TIMEOUT_MS') ?? 600_000);
    this.keepReleases = Number(this.config.get<string>('DEPLOY_KEEP_RELEASES') ?? 5);
  }

  /**
   * On worker startup, release any orphaned project Redis locks and mark interrupted RUNNING
   * deployments as FAILED so a service restart never leaves a domain deadlocked.
   */
  async onModuleInit(): Promise<void> {
    try {
      const lockKeys = await this.redis.client.keys('deploymgr:lock:project:*');
      if (lockKeys.length > 0) {
        await this.redis.client.del(...lockKeys);
        this.logger.warn(`Cleared ${lockKeys.length} orphaned project lock(s) on worker startup`);
      }

      const stale = await this.prisma.deployment.findMany({
        where: { status: 'RUNNING' },
        select: { id: true, projectId: true },
      });
      if (stale.length > 0) {
        const now = new Date();
        await this.prisma.deployment.updateMany({
          where: { id: { in: stale.map((s) => s.id) } },
          data: {
            status: 'FAILED',
            errorSummary: 'Deployment worker restarted while job was in progress. Re-run deploy.',
            finishedAt: now,
          },
        });
        await this.prisma.project.updateMany({
          where: { id: { in: stale.map((s) => s.projectId) }, status: 'DEPLOYING' },
          data: { status: 'FAILED', lastError: 'Worker restarted mid-deployment' },
        });
        this.logger.warn(`Recovered ${stale.length} interrupted RUNNING deployment(s) on startup`);
      }
    } catch (err) {
      this.logger.warn(
        `Startup recovery check skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Acquires a per-project distributed Redis lock so two overlapping deployments on the same domain never collide.
   */
  private async acquireProjectLock(projectId: string, token: string): Promise<boolean> {
    const key = `deploymgr:lock:project:${projectId}`;
    const maxWaitMs = 120_000;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const ok = await this.redis.client.set(key, token, 'PX', 660_000, 'NX');
      if (ok === 'OK') return true;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return false;
  }

  private async releaseProjectLock(projectId: string, token: string): Promise<void> {
    const key = `deploymgr:lock:project:${projectId}`;
    const current = await this.redis.client.get(key);
    if (current === token) {
      await this.redis.client.del(key);
    }
  }

  async process(job: Job<DeployJobData>): Promise<void> {
    const { deploymentId, projectId, kind, targetReleaseId } = job.data;
    const lockToken = `${deploymentId}:${Date.now()}`;
    let seq = 0;
    let secretsToRedact: string[] = [];

    const pushLog = async (stage: string, level: 'info' | 'warn' | 'error', message: string) => {
      seq += 1;
      await this.logs.appendLog(deploymentId, seq, stage, level, message, secretsToRedact);
    };

    const acquired = await this.acquireProjectLock(projectId, lockToken);
    if (!acquired) {
      await this.prisma.deployment.update({
        where: { id: deploymentId },
        data: {
          status: 'FAILED',
          errorSummary: 'Timed out waiting for another deployment on this domain to finish',
          finishedAt: new Date(),
        },
      });
      await this.logs.publishDone(deploymentId, 'FAILED');
      return;
    }

    const startedAt = new Date();
    try {
      const deployment = await this.prisma.deployment.findUnique({ where: { id: deploymentId } });
      const project = await this.prisma.project.findUnique({ where: { id: projectId } });
      if (!deployment || !project) {
        throw new Error('Deployment or Project record no longer exists');
      }

      const queueWaitMs = Math.max(0, startedAt.getTime() - deployment.queuedAt.getTime());

      await Promise.all([
        this.prisma.deployment.update({
          where: { id: deploymentId },
          data: { status: 'RUNNING', startedAt, queueWaitMs },
        }),
        this.prisma.project.update({
          where: { id: projectId },
          data: { status: 'DEPLOYING', lastError: null },
        }),
      ]);

      // Handle 1-Click Rollback
      if (kind === 'rollback') {
        if (!targetReleaseId) throw new Error('Missing targetReleaseId for rollback');
        await pushLog(
          'ROLLBACK',
          'info',
          `Starting instant rollback of ${project.domain} to ${targetReleaseId}`,
        );

        const rb = await this.broker.rollbackRelease({
          domain: project.domain,
          hestiaUser: project.hestiaUser,
          targetReleaseId,
          runtimeKind: project.runtimeKind as RuntimeKind,
          hestiaTemplate: project.hestiaTemplate as HestiaTemplate,
          outputDirectory: project.outputDirectory,
          phpVersion: project.phpVersion,
          startCommand: project.startCommand,
          assignedPort: project.assignedPort,
          healthCheckPath: project.healthCheckPath,
        });

        await pushLog('ROLLBACK', 'info', `Traffic cleanly restored to release ${rb.rolledBackTo}`);
        const finishedAt = new Date();
        await Promise.all([
          this.prisma.deployment.update({
            where: { id: deploymentId },
            data: {
              status: 'SUCCESS',
              currentStage: 'ROLLBACK',
              activePort: rb.activePort,
              executionMs: finishedAt.getTime() - startedAt.getTime(),
              finishedAt,
            },
          }),
          this.prisma.project.update({
            where: { id: projectId },
            data: {
              status: 'ACTIVE',
              activeReleaseId: rb.rolledBackTo,
              lastDeployedAt: finishedAt,
              lastError: null,
            },
          }),
        ]);
        await this.logs.publishDone(deploymentId, 'SUCCESS');
        return;
      }

      // Full Zero-Downtime Deployment Execution
      const envVars = await this.projects.getDecryptedEnvMap(project.id);
      const secretKeyPattern =
        /(SECRET|KEY|PASS|PASSWORD|TOKEN|AUTH|PRIVATE|CREDENTIAL|DATABASE_URL|REDIS_URL|DSN)/i;
      secretsToRedact = Object.entries(envVars)
        .filter(([k, v]) => secretKeyPattern.test(k) && v.length >= 6)
        .map(([, v]) => v);

      let httpAuthToken: string | undefined;
      let sshPrivateKey: string | undefined;

      if (project.gitAuthMode === 'GITHUB_APP') {
        httpAuthToken = await this.github.getInstallationToken();
        if (httpAuthToken) secretsToRedact.push(httpAuthToken);
      } else if (project.gitAuthMode === 'HTTPS_TOKEN' && project.httpsTokenEnc) {
        httpAuthToken = this.crypto.decrypt(project.httpsTokenEnc);
        secretsToRedact.push(httpAuthToken);
      } else if (project.gitAuthMode === 'SSH_DEPLOY_KEY' && project.sshPrivateKeyEnc) {
        sshPrivateKey = this.crypto.decrypt(project.sshPrivateKeyEnc);
      }

      // Blue-Green standby port allocation for Node apps (and unconfigured defaults that may auto-detect as Node)
      let standbyPort: number | null = null;
      const mayAutoAdoptNode =
        project.stackType === 'STATIC_HTML' &&
        !project.installCommand &&
        !project.buildCommand &&
        !project.startCommand &&
        !project.outputDirectory;
      if (project.runtimeKind === 'node' || mayAutoAdoptNode) {
        standbyPort = await this.projects.allocatePort(project.serverId, project.assignedPort);
      }

      await pushLog(
        'PREFLIGHT',
        'info',
        `Dispatching ${project.stackType} deploy for ${project.domain} (${deployment.branch})`,
      );

      const result = await this.broker.executeDeploy({
        projectId: project.id,
        deploymentId: deployment.id,
        releaseId: deployment.releaseId,
        domain: project.domain,
        hestiaUser: project.hestiaUser,
        stackType: project.stackType as StackType,
        runtimeKind: project.runtimeKind as RuntimeKind,
        hestiaTemplate: project.hestiaTemplate as HestiaTemplate,
        repoUrl: project.repoUrl!,
        branch: deployment.branch,
        rootDirectory: project.rootDirectory,
        httpAuthToken,
        sshPrivateKey,
        installCommand: project.installCommand,
        buildCommand: project.buildCommand,
        startCommand: project.startCommand,
        outputDirectory: project.outputDirectory,
        phpVersion: project.phpVersion,
        sharedPaths: project.sharedPaths,
        envVars,
        assignedPort: project.assignedPort,
        standbyPort,
        healthCheckPath: project.healthCheckPath,
        healthCheckTimeoutSec: project.healthCheckTimeout,
        runLaravelMigrations: project.runLaravelMigrations,
        buildMemoryMb: this.buildMemoryMb,
        buildTimeoutMs: this.buildTimeoutMs,
        keepReleases: this.keepReleases,
      });

      for (const entry of result.logs) {
        await pushLog(entry.stage, entry.level, entry.message);
      }

      const finishedAt = new Date();
      await Promise.all([
        this.prisma.deployment.update({
          where: { id: deploymentId },
          data: {
            status: 'SUCCESS',
            currentStage: 'CLEANUP',
            commitSha: result.commitSha,
            commitMessage: result.commitMessage || deployment.commitMessage,
            commitAuthor: result.commitAuthor || deployment.commitAuthor,
            releasePath: result.releasePath,
            activePort: result.activePort,
            executionMs: finishedAt.getTime() - startedAt.getTime(),
            stageTimingsJson: result.stageTimingsMs as Prisma.InputJsonValue,
            finishedAt,
          },
        }),
        this.prisma.project.update({
          where: { id: projectId },
          data: {
            status: 'ACTIVE',
            activeReleaseId: deployment.releaseId,
            assignedPort: result.activePort ?? project.assignedPort,
            ...(result.adoptedPlan
              ? {
                  stackType: result.adoptedPlan.stackType,
                  runtimeKind: result.adoptedPlan.runtimeKind,
                  hestiaTemplate: result.adoptedPlan.hestiaTemplate,
                  installCommand: result.adoptedPlan.installCommand,
                  buildCommand: result.adoptedPlan.buildCommand,
                  startCommand: result.adoptedPlan.startCommand,
                  outputDirectory: result.adoptedPlan.outputDirectory,
                  sharedPaths: result.adoptedPlan.sharedPaths,
                }
              : {}),
            lastDeployedAt: finishedAt,
            lastError: null,
          },
        }),
      ]);

      await pushLog(
        'CLEANUP',
        'info',
        `Deployment completed successfully in ${((finishedAt.getTime() - startedAt.getTime()) / 1000).toFixed(2)}s`,
      );
      await this.logs.publishDone(deploymentId, 'SUCCESS');
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Deployment failed unexpectedly';
      this.logger.error(`Deployment ${deploymentId} failed: ${errorMsg}`);
      await pushLog('ERROR', 'error', errorMsg);

      const finishedAt = new Date();
      await Promise.all([
        this.prisma.deployment.update({
          where: { id: deploymentId },
          data: {
            status: 'FAILED',
            errorSummary: this.crypto.redactSecrets(errorMsg, secretsToRedact).slice(0, 1000),
            executionMs: finishedAt.getTime() - startedAt.getTime(),
            finishedAt,
          },
        }),
        this.prisma.project.update({
          where: { id: projectId },
          data: {
            status: 'FAILED',
            lastError: this.crypto.redactSecrets(errorMsg, secretsToRedact).slice(0, 500),
          },
        }),
      ]);
      await this.logs.publishDone(deploymentId, 'FAILED');
    } finally {
      await this.releaseProjectLock(projectId, lockToken);
    }
  }
}
