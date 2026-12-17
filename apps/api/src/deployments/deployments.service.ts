import * as crypto from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Queue } from 'bullmq';
import type { DeploymentTrigger } from '@deploymgr/shared';
import { AuditService } from '../common/audit.service';
import type { AuthenticatedUser } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { ProjectsService } from '../projects/projects.service';

export const DEPLOYMENTS_QUEUE = 'deployments';

export interface DeployJobData {
  deploymentId: string;
  projectId: string;
  kind: 'deploy' | 'rollback';
  targetReleaseId?: string;
}

@Injectable()
export class DeploymentsService {
  constructor(
    @InjectQueue(DEPLOYMENTS_QUEUE) private readonly queue: Queue<DeployJobData>,
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly audit: AuditService,
  ) {}

  private generateReleaseId(): string {
    const stamp = new Date()
      .toISOString()
      .replace(/[-:TZ.]/g, '')
      .slice(0, 14);
    const rand = crypto.randomBytes(3).toString('hex');
    return `rel_${stamp}_${rand}`;
  }

  async enqueueDeploy(params: {
    projectId: string;
    trigger: DeploymentTrigger;
    actor?: AuthenticatedUser | null;
    branch?: string;
    commitSha?: string;
    commitMessage?: string;
    commitAuthor?: string;
    githubDeliveryId?: string;
  }) {
    if (params.actor) {
      await this.projects.assertAccess(params.actor, params.projectId, { requireDeploy: true });
    }

    const project = await this.prisma.project.findUnique({ where: { id: params.projectId } });
    if (!project) throw new NotFoundException('Project not found');
    if (!project.repoUrl) {
      throw new BadRequestException('Connect a Git repository to this project before deploying');
    }

    // Webhook idempotency check
    if (params.githubDeliveryId) {
      const existing = await this.prisma.deployment.findFirst({
        where: { githubDeliveryId: params.githubDeliveryId, projectId: project.id },
      });
      if (existing) return existing;
    }

    const releaseId = this.generateReleaseId();
    const isHeavyBuild = ['REACT_VITE', 'NEXT_STATIC', 'NEXT_SSR', 'NESTJS', 'LARAVEL'].includes(
      project.stackType,
    );

    const deployment = await this.prisma.deployment.create({
      data: {
        projectId: project.id,
        triggeredById: params.actor?.id ?? null,
        releaseId,
        trigger: params.trigger,
        status: 'QUEUED',
        currentStage: 'PREFLIGHT',
        branch: params.branch ?? project.branch,
        commitSha: params.commitSha ?? null,
        commitMessage: params.commitMessage ?? null,
        commitAuthor: params.commitAuthor ?? null,
        githubDeliveryId: params.githubDeliveryId ?? null,
        isHeavyBuild,
      },
    });

    await this.queue.add(
      'execute-deploy',
      {
        deploymentId: deployment.id,
        projectId: project.id,
        kind: 'deploy',
      },
      {
        jobId: deployment.id,
        attempts: 1,
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    );

    await this.audit.log({
      actorId: params.actor?.id ?? null,
      actorEmail: params.actor?.email ?? 'webhook',
      action: 'deployment.queued',
      resourceType: 'deployment',
      resourceId: deployment.id,
      metadata: { domain: project.domain, trigger: params.trigger, branch: deployment.branch },
    });

    return deployment;
  }

  async enqueueRollback(actor: AuthenticatedUser, projectId: string, targetDeploymentId: string) {
    await this.projects.assertAccess(actor, projectId, { requireDeploy: true });

    const target = await this.prisma.deployment.findFirst({
      where: { id: targetDeploymentId, projectId, status: 'SUCCESS' },
    });
    if (!target) {
      throw new BadRequestException('Rollback target must be a previous SUCCESS deployment');
    }

    const releaseId = `rb_${this.generateReleaseId()}`;
    const deployment = await this.prisma.deployment.create({
      data: {
        projectId,
        triggeredById: actor.id,
        releaseId,
        trigger: 'ROLLBACK',
        status: 'QUEUED',
        currentStage: 'ROLLBACK',
        branch: target.branch,
        commitSha: target.commitSha,
        commitMessage: `Rollback to ${target.releaseId}`,
        commitAuthor: actor.name,
        rollbackTargetId: target.releaseId,
        isHeavyBuild: false,
      },
    });

    await this.queue.add(
      'execute-rollback',
      {
        deploymentId: deployment.id,
        projectId,
        kind: 'rollback',
        targetReleaseId: target.releaseId,
      },
      {
        jobId: deployment.id,
        priority: 1,
        attempts: 1,
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    );

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'deployment.rollback_queued',
      resourceType: 'deployment',
      resourceId: deployment.id,
      metadata: { targetReleaseId: target.releaseId },
    });

    return deployment;
  }

  async listDeployments(
    user: AuthenticatedUser,
    filters: { projectId?: string; status?: string; take?: number },
  ) {
    const isElevated = user.role === 'ADMIN' || user.role === 'OPERATOR';
    const where: Prisma.DeploymentWhereInput = {
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      ...(filters.status ? { status: filters.status as Prisma.EnumDeploymentStatusFilter } : {}),
      ...(isElevated ? {} : { project: { members: { some: { userId: user.id } } } }),
    };

    return this.prisma.deployment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, filters.take ?? 50),
      include: {
        project: { select: { id: true, name: true, domain: true, stackType: true } },
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async getDeployment(user: AuthenticatedUser, deploymentId: string) {
    const dep = await this.prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: {
        project: {
          select: { id: true, name: true, domain: true, stackType: true, runtimeKind: true },
        },
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    });
    if (!dep) throw new NotFoundException('Deployment not found');
    await this.projects.assertAccess(user, dep.projectId);
    return dep;
  }
}
