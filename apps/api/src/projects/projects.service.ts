import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type {
  GitAuthMode,
  HestiaTemplate,
  LaravelMaintenanceAction,
  RuntimeKind,
  StackType,
} from '@deploymgr/shared';
import { BrokerClientService } from '../broker/broker-client.service';
import { AuditService } from '../common/audit.service';
import { CryptoService } from '../common/crypto.service';
import type { AuthenticatedUser } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';

export interface StackPresetDefaults {
  runtimeKind: RuntimeKind;
  hestiaTemplate: HestiaTemplate;
  installCommand: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  outputDirectory: string | null;
  sharedPaths: string[];
  healthCheckPath: string;
}

export function getStackPresetDefaults(stackType: StackType): StackPresetDefaults {
  switch (stackType) {
    case 'LARAVEL':
      return {
        runtimeKind: 'php',
        hestiaTemplate: 'deploymgr-laravel',
        installCommand:
          'composer install --no-dev --optimize-autoloader --no-interaction --no-scripts',
        buildCommand: null,
        startCommand: null,
        outputDirectory: 'public',
        sharedPaths: ['storage'],
        healthCheckPath: '/',
      };
    case 'PHP':
      return {
        runtimeKind: 'php',
        hestiaTemplate: 'deploymgr-php',
        installCommand: null,
        buildCommand: null,
        startCommand: null,
        outputDirectory: null,
        sharedPaths: [],
        healthCheckPath: '/',
      };
    case 'NESTJS':
      return {
        runtimeKind: 'node',
        hestiaTemplate: 'deploymgr-proxy',
        installCommand: 'npm ci --no-audit --no-fund',
        buildCommand: 'npm run build',
        startCommand: 'node dist/main.js',
        outputDirectory: 'dist',
        sharedPaths: [],
        healthCheckPath: '/health',
      };
    case 'NODE_APP':
      return {
        runtimeKind: 'node',
        hestiaTemplate: 'deploymgr-proxy',
        installCommand: 'npm ci --no-audit --no-fund',
        buildCommand: 'npm run build',
        startCommand: 'npm run start',
        outputDirectory: 'dist',
        sharedPaths: [],
        healthCheckPath: '/',
      };
    case 'NEXT_SSR':
      return {
        runtimeKind: 'node',
        hestiaTemplate: 'deploymgr-proxy',
        installCommand: 'npm ci --no-audit --no-fund',
        buildCommand: 'npm run build',
        startCommand: 'npx next start -H 127.0.0.1 -p $PORT',
        outputDirectory: '.next',
        sharedPaths: [],
        healthCheckPath: '/',
      };
    case 'NEXT_STATIC':
      return {
        runtimeKind: 'static',
        hestiaTemplate: 'deploymgr-spa',
        installCommand: 'npm ci --no-audit --no-fund',
        buildCommand: 'npm run build',
        startCommand: null,
        outputDirectory: 'out',
        sharedPaths: [],
        healthCheckPath: '/',
      };
    case 'REACT_VITE':
      return {
        runtimeKind: 'static',
        hestiaTemplate: 'deploymgr-spa',
        installCommand: 'npm ci --no-audit --no-fund',
        buildCommand: 'npm run build',
        startCommand: null,
        outputDirectory: 'dist',
        sharedPaths: [],
        healthCheckPath: '/',
      };
    case 'STATIC_HTML':
    case 'CUSTOM':
    default:
      return {
        runtimeKind: 'static',
        hestiaTemplate: 'deploymgr-static',
        installCommand: null,
        buildCommand: null,
        startCommand: null,
        outputDirectory: null,
        sharedPaths: [],
        healthCheckPath: '/',
      };
  }
}

@Injectable()
export class ProjectsService {
  private readonly portStart: number;
  private readonly portEnd: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly broker: BrokerClientService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {
    this.portStart = Number(this.config.get<string>('DEPLOY_PORT_RANGE_START') ?? 4100);
    this.portEnd = Number(this.config.get<string>('DEPLOY_PORT_RANGE_END') ?? 4999);
  }

  /**
   * Enforces project-scoped RBAC: ADMIN/OPERATOR see all projects; DEVELOPER/VIEWER see only assigned ones.
   */
  async assertAccess(
    user: AuthenticatedUser,
    projectId: string,
    opts: { requireWrite?: boolean; requireDeploy?: boolean; requireEnvEdit?: boolean } = {},
  ) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: { server: true },
    });
    if (!project) throw new NotFoundException('Project not found');

    if (user.role === 'ADMIN' || user.role === 'OPERATOR') {
      return project;
    }

    const membership = await this.prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: user.id } },
    });
    if (!membership) {
      throw new ForbiddenException('You do not have access to this project');
    }

    if (opts.requireWrite) {
      throw new ForbiddenException('Only Admin or Operator can modify project infrastructure');
    }
    if (opts.requireDeploy && (user.role === 'VIEWER' || !membership.canDeploy)) {
      throw new ForbiddenException('Deploy permission is not granted for your account');
    }
    if (opts.requireEnvEdit && (user.role === 'VIEWER' || !membership.canEditEnv)) {
      throw new ForbiddenException('Environment edit permission is not granted for your account');
    }

    return project;
  }

  /**
   * Allocates the next free internal loopback port for a Node/NestJS/Next SSR project on a server.
   */
  async allocatePort(serverId: string, excludePort?: number | null): Promise<number> {
    const usedRows = await this.prisma.project.findMany({
      where: { serverId, assignedPort: { not: null } },
      select: { assignedPort: true },
    });
    const used = new Set(usedRows.map((r) => r.assignedPort!));
    if (excludePort) used.add(excludePort);

    for (let port = this.portStart; port <= this.portEnd; port++) {
      if (!used.has(port)) return port;
    }
    throw new ConflictException(
      `No free internal ports remaining in ${this.portStart}-${this.portEnd}`,
    );
  }

  /**
   * Ultra-fast (<50ms) dashboard overview built solely from indexed PostgreSQL queries in parallel.
   */
  async getDashboardSummary(user: AuthenticatedUser) {
    const isElevated = user.role === 'ADMIN' || user.role === 'OPERATOR';
    const projectFilter: Prisma.ProjectWhereInput = isElevated
      ? {}
      : { members: { some: { userId: user.id } } };

    const [
      totalDomains,
      connectedCount,
      autoDeployCount,
      failedProjectsCount,
      runningDeployments,
      queuedDeployments,
      recentDeployments,
      servers,
    ] = await Promise.all([
      this.prisma.project.count({ where: projectFilter }),
      this.prisma.project.count({ where: { ...projectFilter, repoUrl: { not: null } } }),
      this.prisma.project.count({ where: { ...projectFilter, autoDeploy: true } }),
      this.prisma.project.count({ where: { ...projectFilter, status: 'FAILED' } }),
      this.prisma.deployment.count({
        where: { status: 'RUNNING', project: projectFilter },
      }),
      this.prisma.deployment.count({
        where: { status: 'QUEUED', project: projectFilter },
      }),
      this.prisma.deployment.findMany({
        where: { project: projectFilter },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          project: {
            select: { id: true, domain: true, name: true, stackType: true },
          },
          triggeredBy: { select: { id: true, name: true, email: true } },
        },
      }),
      this.prisma.server.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          slug: true,
          name: true,
          hostname: true,
          status: true,
          hestiaVersion: true,
          lastSyncedAt: true,
          telemetryJson: true,
        },
      }),
    ]);

    const concurrency = Number(this.config.get<string>('DEPLOY_CONCURRENCY') ?? 2);

    return {
      kpis: {
        totalDomains,
        connected: connectedCount,
        autoDeployOn: autoDeployCount,
        needsAttention: failedProjectsCount,
      },
      capacity: {
        running: runningDeployments,
        queued: queuedDeployments,
        maxConcurrency: concurrency,
        slotsAvailable: Math.max(0, concurrency - runningDeployments),
      },
      recentDeployments,
      servers,
    };
  }

  async listProjects(
    user: AuthenticatedUser,
    filters: { search?: string; stack?: string; status?: string; serverId?: string },
  ) {
    const isElevated = user.role === 'ADMIN' || user.role === 'OPERATOR';
    const where: Prisma.ProjectWhereInput = {
      ...(isElevated ? {} : { members: { some: { userId: user.id } } }),
      ...(filters.serverId ? { serverId: filters.serverId } : {}),
      ...(filters.stack ? { stackType: filters.stack as StackType } : {}),
      ...(filters.status ? { status: filters.status as Prisma.EnumProjectStatusFilter } : {}),
      ...(filters.search
        ? {
            OR: [
              { domain: { contains: filters.search, mode: 'insensitive' } },
              { name: { contains: filters.search, mode: 'insensitive' } },
              { githubRepoFullName: { contains: filters.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.project.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true,
        serverId: true,
        name: true,
        domain: true,
        hestiaUser: true,
        sslEnabled: true,
        status: true,
        stackType: true,
        runtimeKind: true,
        branch: true,
        repoUrl: true,
        githubRepoFullName: true,
        autoDeploy: true,
        assignedPort: true,
        activeReleaseId: true,
        lastDeployedAt: true,
        lastError: true,
        updatedAt: true,
        server: { select: { id: true, name: true, hostname: true } },
      },
    });
  }

  async getProjectDetail(user: AuthenticatedUser, projectId: string) {
    await this.assertAccess(user, projectId);
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        server: {
          select: { id: true, name: true, hostname: true, hestiaUsers: true, telemetryJson: true },
        },
        members: {
          include: {
            user: { select: { id: true, name: true, email: true, role: true } },
          },
        },
        envVariables: {
          orderBy: { key: 'asc' },
          select: { id: true, key: true, isSecret: true, updatedAt: true },
        },
        deployments: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            triggeredBy: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found');

    // Never expose encrypted secrets directly in detail response
    const {
      sshPrivateKeyEnc: _a,
      httpsTokenEnc: _b,
      webhookSecretEnc: _c,
      ...safeProject
    } = project;

    return {
      ...safeProject,
      hasSshDeployKey: Boolean(project.sshPublicKey),
      hasWebhookSecret: Boolean(project.webhookSecretHash),
    };
  }

  async createProject(
    actor: AuthenticatedUser,
    input: {
      serverId: string;
      name: string;
      domain: string;
      hestiaUser: string;
      provisionInHestia: boolean;
      enableSsl: boolean;
      stackType: StackType;
      phpVersion?: string | null;
      gitAuthMode: GitAuthMode;
      repoUrl?: string | null;
      githubRepoFullName?: string | null;
      branch: string;
      rootDirectory: string;
      autoDeploy: boolean;
      installCommand?: string | null;
      buildCommand?: string | null;
      startCommand?: string | null;
      outputDirectory?: string | null;
      healthCheckPath?: string;
      runLaravelMigrations?: boolean;
      httpsToken?: string;
    },
  ) {
    const server = await this.prisma.server.findUnique({ where: { id: input.serverId } });
    if (!server) throw new NotFoundException('Target server not found');

    const exists = await this.prisma.project.findUnique({
      where: { serverId_domain: { serverId: input.serverId, domain: input.domain } },
    });
    if (exists) {
      throw new ConflictException(`Domain "${input.domain}" already exists on this server`);
    }

    let sslEnabled = false;
    if (input.provisionInHestia) {
      const prov = await this.broker.provisionDomain({
        hestiaUser: input.hestiaUser,
        domain: input.domain,
        enableSsl: input.enableSsl,
        phpVersion: input.phpVersion ?? undefined,
      });
      sslEnabled = prov.sslEnabled;
    }

    const preset = getStackPresetDefaults(input.stackType);
    const assignedPort =
      preset.runtimeKind === 'node' ? await this.allocatePort(input.serverId) : null;

    // Auto-generate per-project webhook secret & optional SSH Deploy Key
    const rawWebhookSecret = this.crypto.randomTokenHex(24);
    const webhookSecretEnc = this.crypto.encrypt(rawWebhookSecret);
    const webhookSecretHash = this.crypto.sha256Hex(rawWebhookSecret);

    let sshPublicKey: string | null = null;
    let sshPrivateKeyEnc: string | null = null;
    if (input.gitAuthMode === 'SSH_DEPLOY_KEY') {
      const pair = this.crypto.generateSshDeployKeyPair(`deploymgr@${input.domain}`);
      sshPublicKey = pair.publicKey;
      sshPrivateKeyEnc = this.crypto.encrypt(pair.privateKey);
    }

    const created = await this.prisma.project.create({
      data: {
        serverId: input.serverId,
        name: input.name.trim(),
        domain: input.domain,
        hestiaUser: input.hestiaUser,
        sslEnabled,
        stackType: input.stackType,
        runtimeKind: preset.runtimeKind,
        hestiaTemplate: preset.hestiaTemplate,
        phpVersion: input.phpVersion ?? (preset.runtimeKind === 'php' ? '8.3' : null),
        rootDirectory: input.rootDirectory,
        installCommand:
          input.installCommand !== undefined ? input.installCommand : preset.installCommand,
        buildCommand: input.buildCommand !== undefined ? input.buildCommand : preset.buildCommand,
        startCommand: input.startCommand !== undefined ? input.startCommand : preset.startCommand,
        outputDirectory:
          input.outputDirectory !== undefined ? input.outputDirectory : preset.outputDirectory,
        sharedPaths: preset.sharedPaths,
        runLaravelMigrations: Boolean(input.runLaravelMigrations),
        gitAuthMode: input.gitAuthMode,
        repoUrl: input.repoUrl ?? null,
        githubRepoFullName: input.githubRepoFullName ?? null,
        branch: input.branch,
        autoDeploy: input.autoDeploy,
        sshPublicKey,
        sshPrivateKeyEnc,
        httpsTokenEnc: input.httpsToken ? this.crypto.encrypt(input.httpsToken) : null,
        webhookSecretEnc,
        webhookSecretHash,
        assignedPort,
        healthCheckPath: input.healthCheckPath ?? preset.healthCheckPath,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.created',
      resourceType: 'project',
      resourceId: created.id,
      metadata: { domain: created.domain, stackType: created.stackType, assignedPort },
    });

    return {
      project: created,
      generatedWebhookSecret: rawWebhookSecret,
      sshPublicKey,
    };
  }

  async updateProject(
    actor: AuthenticatedUser,
    projectId: string,
    input: Partial<{
      name: string;
      stackType: StackType;
      phpVersion: string | null;
      gitAuthMode: GitAuthMode;
      repoUrl: string | null;
      githubRepoFullName: string | null;
      branch: string;
      rootDirectory: string;
      autoDeploy: boolean;
      installCommand: string | null;
      buildCommand: string | null;
      startCommand: string | null;
      outputDirectory: string | null;
      sharedPaths: string[];
      healthCheckPath: string;
      healthCheckTimeout: number;
      runLaravelMigrations: boolean;
      httpsToken: string | null;
    }>,
  ) {
    const existing = await this.assertAccess(actor, projectId, { requireWrite: true });

    const data: Prisma.ProjectUpdateInput = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.phpVersion !== undefined) data.phpVersion = input.phpVersion;
    if (input.gitAuthMode !== undefined) data.gitAuthMode = input.gitAuthMode;
    if (input.repoUrl !== undefined) data.repoUrl = input.repoUrl;
    if (input.githubRepoFullName !== undefined) data.githubRepoFullName = input.githubRepoFullName;
    if (input.branch !== undefined) data.branch = input.branch;
    if (input.rootDirectory !== undefined) data.rootDirectory = input.rootDirectory;
    if (input.autoDeploy !== undefined) data.autoDeploy = input.autoDeploy;
    if (input.installCommand !== undefined) data.installCommand = input.installCommand;
    if (input.buildCommand !== undefined) data.buildCommand = input.buildCommand;
    if (input.startCommand !== undefined) data.startCommand = input.startCommand;
    if (input.outputDirectory !== undefined) data.outputDirectory = input.outputDirectory;
    if (input.sharedPaths !== undefined) data.sharedPaths = input.sharedPaths;
    if (input.healthCheckPath !== undefined) data.healthCheckPath = input.healthCheckPath;
    if (input.healthCheckTimeout !== undefined) data.healthCheckTimeout = input.healthCheckTimeout;
    if (input.runLaravelMigrations !== undefined) {
      data.runLaravelMigrations = input.runLaravelMigrations;
    }
    if (input.httpsToken !== undefined) {
      data.httpsTokenEnc = input.httpsToken ? this.crypto.encrypt(input.httpsToken) : null;
    }

    if (input.stackType && input.stackType !== existing.stackType) {
      const preset = getStackPresetDefaults(input.stackType);
      data.stackType = input.stackType;
      data.runtimeKind = preset.runtimeKind;
      data.hestiaTemplate = preset.hestiaTemplate;
      if (!input.installCommand) data.installCommand = preset.installCommand;
      if (!input.buildCommand) data.buildCommand = preset.buildCommand;
      if (!input.startCommand) data.startCommand = preset.startCommand;
      if (!input.outputDirectory) data.outputDirectory = preset.outputDirectory;
      if (!input.sharedPaths || input.sharedPaths.length === 0) {
        data.sharedPaths = preset.sharedPaths;
      }
      if (!input.healthCheckPath) data.healthCheckPath = preset.healthCheckPath;
      if (preset.runtimeKind === 'node' && !existing.assignedPort) {
        data.assignedPort = await this.allocatePort(existing.serverId);
      }
    }

    const updated = await this.prisma.project.update({
      where: { id: projectId },
      data,
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.updated',
      resourceType: 'project',
      resourceId: projectId,
      metadata: {
        domain: updated.domain,
        stackType: updated.stackType,
        autoDeploy: updated.autoDeploy,
      },
    });

    return updated;
  }

  async deleteProject(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId, { requireWrite: true });
    await this.prisma.project.delete({ where: { id: projectId } });
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.deleted',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { domain: project.domain },
    });
    return { deleted: true };
  }

  async generateSshKey(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId, { requireWrite: true });
    const pair = this.crypto.generateSshDeployKeyPair(`deploymgr@${project.domain}`);
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        gitAuthMode: 'SSH_DEPLOY_KEY',
        sshPublicKey: pair.publicKey,
        sshPrivateKeyEnc: this.crypto.encrypt(pair.privateKey),
      },
    });
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.ssh_key_rotated',
      resourceType: 'project',
      resourceId: projectId,
    });
    return { sshPublicKey: pair.publicKey };
  }

  async rotateWebhookSecret(actor: AuthenticatedUser, projectId: string) {
    await this.assertAccess(actor, projectId, { requireWrite: true });
    const rawSecret = this.crypto.randomTokenHex(24);
    await this.prisma.project.update({
      where: { id: projectId },
      data: {
        webhookSecretEnc: this.crypto.encrypt(rawSecret),
        webhookSecretHash: this.crypto.sha256Hex(rawSecret),
      },
    });
    return { webhookSecret: rawSecret };
  }

  async enableSsl(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId, { requireWrite: true });
    await this.broker.enableSsl({ hestiaUser: project.hestiaUser, domain: project.domain });
    await this.prisma.project.update({
      where: { id: projectId },
      data: { sslEnabled: true },
    });
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.ssl_enabled',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { domain: project.domain },
    });
    return { sslEnabled: true };
  }

  async checkDns(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId);
    return this.broker.checkDns(project.domain);
  }

  async upsertEnvVariables(
    actor: AuthenticatedUser,
    projectId: string,
    variables: Array<{ key: string; value: string; isSecret?: boolean }>,
  ) {
    await this.assertAccess(actor, projectId, { requireEnvEdit: true });

    await this.prisma.$transaction(
      variables.map((v) =>
        this.prisma.envVariable.upsert({
          where: { projectId_key: { projectId, key: v.key } },
          update: {
            valueEncrypted: this.crypto.encrypt(v.value),
            isSecret: v.isSecret ?? true,
          },
          create: {
            projectId,
            key: v.key,
            valueEncrypted: this.crypto.encrypt(v.value),
            isSecret: v.isSecret ?? true,
          },
        }),
      ),
    );

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.env_updated',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { keys: variables.map((v) => v.key) },
    });

    return this.prisma.envVariable.findMany({
      where: { projectId },
      orderBy: { key: 'asc' },
      select: { id: true, key: true, isSecret: true, updatedAt: true },
    });
  }

  async deleteEnvVariable(actor: AuthenticatedUser, projectId: string, key: string) {
    await this.assertAccess(actor, projectId, { requireEnvEdit: true });
    await this.prisma.envVariable.delete({
      where: { projectId_key: { projectId, key } },
    });
    return { deleted: true };
  }

  async getDecryptedEnvMap(projectId: string): Promise<Record<string, string>> {
    const rows = await this.prisma.envVariable.findMany({ where: { projectId } });
    const map: Record<string, string> = {};
    for (const row of rows) {
      map[row.key] = this.crypto.decrypt(row.valueEncrypted);
    }
    return map;
  }

  async setProjectMembers(
    actor: AuthenticatedUser,
    projectId: string,
    members: Array<{ userId: string; canDeploy: boolean; canEditEnv: boolean }>,
  ) {
    await this.assertAccess(actor, projectId, { requireWrite: true });
    const deduped = Array.from(new Map(members.map((m) => [m.userId, m])).values());

    await this.prisma.$transaction([
      this.prisma.projectMember.deleteMany({ where: { projectId } }),
      ...deduped.map((m) =>
        this.prisma.projectMember.create({
          data: {
            projectId,
            userId: m.userId,
            canDeploy: m.canDeploy,
            canEditEnv: m.canEditEnv,
          },
        }),
      ),
    ]);

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.members_updated',
      resourceType: 'project',
      resourceId: projectId,
      metadata: { memberCount: deduped.length },
    });

    return this.prisma.projectMember.findMany({
      where: { projectId },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
    });
  }

  async restartProjectApp(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId, { requireDeploy: true });
    if (project.runtimeKind !== 'node' || !project.assignedPort) {
      throw new BadRequestException('Only Node/NestJS/Next SSR apps have a restartable process');
    }
    await this.broker.restartApp(project.domain, project.assignedPort);
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'project.app_restarted',
      resourceType: 'project',
      resourceId: projectId,
    });
    return { restarted: true };
  }

  async getProjectRuntimeLogs(actor: AuthenticatedUser, projectId: string) {
    const project = await this.assertAccess(actor, projectId);
    return this.broker.getAppLogs(
      project.domain,
      project.runtimeKind === 'node' ? project.assignedPort : null,
      150,
      project.hestiaUser,
    );
  }

  async runLaravelAction(
    actor: AuthenticatedUser,
    projectId: string,
    action: LaravelMaintenanceAction,
  ) {
    const project = await this.assertAccess(actor, projectId, { requireDeploy: true });
    if (project.stackType !== 'LARAVEL') {
      throw new BadRequestException(
        'Artisan maintenance actions are only available for Laravel projects',
      );
    }
    const result = await this.broker.runLaravelAction({
      domain: project.domain,
      hestiaUser: project.hestiaUser,
      phpVersion: project.phpVersion,
      action,
    });
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: `project.laravel_${action}`,
      resourceType: 'project',
      resourceId: projectId,
      metadata: { domain: project.domain, action, exitCode: result.exitCode },
    });
    return result;
  }
}
