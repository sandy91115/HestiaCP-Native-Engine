import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { CryptoService } from '../common/crypto.service';
import { AuthenticatedUser, CurrentUser, Public, Roles } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { DeploymentsService } from '../deployments/deployments.service';
import { GitHubService } from './github.service';

const githubConfigSchema = z.object({
  appId: z.string().min(1).max(40),
  appSlug: z.string().max(120).optional(),
  installationId: z.string().min(1).max(40),
  orgName: z.string().max(120).optional(),
  privateKeyPem: z.string().min(50),
  webhookSecret: z.string().min(8).max(256),
});

interface GitHubPushPayload {
  ref?: string;
  deleted?: boolean;
  repository?: { full_name?: string; clone_url?: string };
  head_commit?: {
    id?: string;
    message?: string;
    author?: { name?: string };
  };
}

@Controller()
export class GitHubController {
  constructor(
    private readonly github: GitHubService,
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly deployments: DeploymentsService,
  ) {}

  @Get('github/status')
  status() {
    return this.github.getStatus();
  }

  @Roles('ADMIN')
  @Post('github/config')
  saveConfig(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    const parsed = githubConfigSchema.parse(body);
    return this.github.saveConfig(actor, parsed);
  }

  @Roles('ADMIN')
  @Delete('github/config')
  disconnect(@CurrentUser() actor: AuthenticatedUser) {
    return this.github.disconnect(actor);
  }

  @Get('github/repos')
  listRepos() {
    return this.github.listAccessibleRepos();
  }

  @Get('github/repos/:owner/:repo/branches')
  listBranches(@Param('owner') owner: string, @Param('repo') repo: string) {
    return this.github.listRepoBranches(owner, repo);
  }

  /**
   * Public GitHub App Webhook receiver (verified via HMAC-SHA256 + idempotency delivery ID).
   * Uses the composite index (githubRepoFullName, branch, autoDeploy) for instant <1ms matching.
   */
  @Public()
  @SkipThrottle()
  @Post('webhooks/github')
  async handleGlobalWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string,
    @Headers('x-github-event') event: string,
    @Headers('x-github-delivery') deliveryId: string,
    @Body() payload: GitHubPushPayload,
  ) {
    if (!req.rawBody) throw new BadRequestException('Missing raw webhook body');
    await this.github.verifyGlobalWebhook(req.rawBody, signature ?? '');

    if (event === 'ping') return { ok: true, pong: true };
    if (event !== 'push' || payload.deleted) return { ok: true, ignored: true };

    const fullName = payload.repository?.full_name;
    const ref = payload.ref ?? '';
    if (!fullName || !ref.startsWith('refs/heads/')) {
      return { ok: true, ignored: true };
    }
    const branch = ref.slice('refs/heads/'.length);

    const matchingProjects = await this.prisma.project.findMany({
      where: {
        githubRepoFullName: fullName,
        branch,
        autoDeploy: true,
        status: { not: 'SUSPENDED' },
      },
      select: { id: true, domain: true },
    });

    const queuedIds: string[] = [];
    for (const proj of matchingProjects) {
      const dep = await this.deployments.enqueueDeploy({
        projectId: proj.id,
        trigger: 'WEBHOOK',
        branch,
        commitSha: payload.head_commit?.id,
        commitMessage: payload.head_commit?.message?.slice(0, 300),
        commitAuthor: payload.head_commit?.author?.name,
        githubDeliveryId: deliveryId,
      });
      queuedIds.push(dep.id);
    }

    return { ok: true, matched: matchingProjects.length, deploymentIds: queuedIds };
  }

  /**
   * Per-project Webhook receiver (for SSH Deploy Key / standalone Git repositories).
   */
  @Public()
  @SkipThrottle()
  @Post('webhooks/project/:projectId')
  async handleProjectWebhook(
    @Param('projectId') projectId: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signature: string,
    @Headers('x-github-event') event: string,
    @Headers('x-github-delivery') deliveryId: string,
    @Body() payload: GitHubPushPayload,
  ) {
    if (!req.rawBody) throw new BadRequestException('Missing raw webhook body');

    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project || !project.webhookSecretEnc) {
      throw new UnauthorizedException('Project webhook is not configured');
    }

    const secret = this.crypto.decrypt(project.webhookSecretEnc);
    if (!this.crypto.verifyGitHubSignature(req.rawBody, secret, signature ?? '')) {
      throw new UnauthorizedException('Invalid project webhook signature');
    }

    if (event === 'ping') return { ok: true, pong: true };
    if (!project.autoDeploy || project.status === 'SUSPENDED') {
      return { ok: true, ignored: 'autoDeploy disabled or project suspended' };
    }

    const ref = payload.ref ?? '';
    const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : project.branch;
    if (branch !== project.branch) {
      return { ok: true, ignored: `Push to ${branch} ignored (tracking ${project.branch})` };
    }

    const dep = await this.deployments.enqueueDeploy({
      projectId: project.id,
      trigger: 'WEBHOOK',
      branch,
      commitSha: payload.head_commit?.id,
      commitMessage: payload.head_commit?.message?.slice(0, 300),
      commitAuthor: payload.head_commit?.author?.name,
      githubDeliveryId: deliveryId,
    });

    return { ok: true, deploymentId: dep.id };
  }
}
