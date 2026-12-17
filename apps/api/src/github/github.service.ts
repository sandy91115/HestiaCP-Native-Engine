import * as crypto from 'node:crypto';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../common/audit.service';
import { CryptoService } from '../common/crypto.service';
import { PrismaService } from '../common/prisma.service';

export interface GitHubRepoSummary {
  id: number;
  fullName: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  cloneUrl: string;
  sshUrl: string;
  updatedAt: string;
}

@Injectable()
export class GitHubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async getStatus() {
    const cfg = await this.prisma.gitHubAppConfig.findFirst({ where: { isActive: true } });
    if (!cfg) {
      return { connected: false };
    }
    return {
      connected: true,
      appId: cfg.appId,
      appSlug: cfg.appSlug,
      installationId: cfg.installationId,
      orgName: cfg.orgName,
      updatedAt: cfg.updatedAt,
    };
  }

  async saveConfig(
    actor: { id: string; email: string },
    input: {
      appId: string;
      appSlug?: string;
      installationId: string;
      orgName?: string;
      privateKeyPem: string;
      webhookSecret: string;
    },
  ) {
    if (!input.privateKeyPem.includes('PRIVATE KEY')) {
      throw new BadRequestException('GitHub App Private Key must be a valid PEM key');
    }

    await this.prisma.gitHubAppConfig.updateMany({
      where: { isActive: true },
      data: { isActive: false },
    });

    const saved = await this.prisma.gitHubAppConfig.upsert({
      where: { appId: input.appId.trim() },
      update: {
        appSlug: input.appSlug?.trim() || null,
        installationId: input.installationId.trim(),
        orgName: input.orgName?.trim() || null,
        privateKeyEncrypted: this.crypto.encrypt(input.privateKeyPem.trim()),
        webhookSecretEncrypted: this.crypto.encrypt(input.webhookSecret.trim()),
        isActive: true,
      },
      create: {
        appId: input.appId.trim(),
        appSlug: input.appSlug?.trim() || null,
        installationId: input.installationId.trim(),
        orgName: input.orgName?.trim() || null,
        privateKeyEncrypted: this.crypto.encrypt(input.privateKeyPem.trim()),
        webhookSecretEncrypted: this.crypto.encrypt(input.webhookSecret.trim()),
        isActive: true,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'github.app_configured',
      resourceType: 'github_app',
      resourceId: saved.id,
      metadata: { appId: saved.appId, orgName: saved.orgName },
    });

    return {
      connected: true,
      appId: saved.appId,
      orgName: saved.orgName,
      installationId: saved.installationId,
    };
  }

  async disconnect(actor: { id: string; email: string }) {
    await this.prisma.gitHubAppConfig.updateMany({
      where: { isActive: true },
      data: { isActive: false },
    });
    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'github.app_disconnected',
      resourceType: 'github_app',
    });
    return { connected: false };
  }

  /**
   * Generates an RS256 GitHub App JWT using native node:crypto and exchanges it for a short-lived installation token.
   */
  async getInstallationToken(): Promise<string> {
    const cfg = await this.prisma.gitHubAppConfig.findFirst({ where: { isActive: true } });
    if (!cfg) {
      throw new BadRequestException('GitHub App is not connected. Configure it in Settings.');
    }

    const privateKeyPem = this.crypto.decrypt(cfg.privateKeyEncrypted);
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iat: nowSec - 60,
        exp: nowSec + 540,
        iss: cfg.appId,
      }),
    ).toString('base64url');

    const signingInput = `${header}.${payload}`;
    const signature = crypto
      .createSign('RSA-SHA256')
      .update(signingInput)
      .sign(privateKeyPem, 'base64url');
    const jwt = `${signingInput}.${signature}`;

    const res = await fetch(
      `https://api.github.com/app/installations/${encodeURIComponent(cfg.installationId)}/access_tokens`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'DeployManager/1.0',
        },
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new BadRequestException(`GitHub App token exchange failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as { token: string };
    return json.token;
  }

  async listAccessibleRepos(): Promise<GitHubRepoSummary[]> {
    const token = await this.getInstallationToken();
    const res = await fetch('https://api.github.com/installation/repositories?per_page=100', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'DeployManager/1.0',
      },
    });
    if (!res.ok) {
      throw new BadRequestException(`Failed to fetch GitHub repositories (${res.status})`);
    }
    const json = (await res.json()) as {
      repositories: Array<{
        id: number;
        full_name: string;
        name: string;
        private: boolean;
        default_branch: string;
        clone_url: string;
        ssh_url: string;
        updated_at: string;
      }>;
    };

    return (json.repositories ?? []).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      name: r.name,
      private: r.private,
      defaultBranch: r.default_branch,
      cloneUrl: r.clone_url,
      sshUrl: r.ssh_url,
      updatedAt: r.updated_at,
    }));
  }

  async listRepoBranches(owner: string, repo: string): Promise<string[]> {
    const token = await this.getInstallationToken();
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'DeployManager/1.0',
        },
      },
    );
    if (!res.ok) {
      throw new BadRequestException(`Failed to fetch branches for ${owner}/${repo}`);
    }
    const branches = (await res.json()) as Array<{ name: string }>;
    return branches.map((b) => b.name);
  }

  async verifyGlobalWebhook(rawBody: Buffer, signatureHeader: string): Promise<void> {
    const cfg = await this.prisma.gitHubAppConfig.findFirst({ where: { isActive: true } });
    if (!cfg) {
      throw new UnauthorizedException('GitHub App webhook secret is not configured');
    }
    const secret = this.crypto.decrypt(cfg.webhookSecretEncrypted);
    if (!this.crypto.verifyGitHubSignature(rawBody, secret, signatureHeader)) {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }
  }
}
