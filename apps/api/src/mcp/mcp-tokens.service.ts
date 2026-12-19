import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { UserRole } from '@deploymgr/shared';
import { AuditService } from '../common/audit.service';
import { CryptoService } from '../common/crypto.service';
import type { AuthenticatedUser } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';

export const MCP_SCOPES = ['read', 'deploy'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

export interface VerifiedMcpAuth {
  tokenId: string;
  tokenName: string;
  scopes: McpScope[];
  user: AuthenticatedUser;
}

@Injectable()
export class McpTokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async listTokens(userId: string) {
    return this.prisma.apiToken.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async createToken(
    actor: AuthenticatedUser,
    input: { name: string; scopes: McpScope[]; expiresInDays?: number | null },
  ) {
    const cleanScopes = Array.from(new Set(input.scopes));
    if (cleanScopes.length === 0) {
      throw new BadRequestException('Select at least one token scope');
    }
    if (actor.role === 'VIEWER' && cleanScopes.includes('deploy')) {
      throw new BadRequestException('Viewer accounts can only create read-only MCP tokens');
    }
    // Always include "read" when "deploy" is granted so agents can inspect status/logs
    if (cleanScopes.includes('deploy') && !cleanScopes.includes('read')) {
      cleanScopes.unshift('read');
    }

    const rawSecret = this.crypto.randomTokenHex(24);
    const plaintextToken = `dm_mcp_${rawSecret}`;
    const tokenPrefix = plaintextToken.slice(0, 15);
    const tokenHash = this.crypto.sha256Hex(plaintextToken);

    const expiresAt =
      input.expiresInDays && input.expiresInDays > 0
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null;

    const created = await this.prisma.apiToken.create({
      data: {
        userId: actor.id,
        name: input.name.trim(),
        tokenPrefix,
        tokenHash,
        scopes: cleanScopes,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'mcp.token_created',
      resourceType: 'api_token',
      resourceId: created.id,
      metadata: { name: created.name, scopes: cleanScopes },
    });

    return {
      token: created,
      plaintextToken,
    };
  }

  async revokeToken(actor: AuthenticatedUser, tokenId: string) {
    const existing = await this.prisma.apiToken.findUnique({ where: { id: tokenId } });
    if (!existing) throw new NotFoundException('API token not found');
    if (existing.userId !== actor.id && actor.role !== 'ADMIN') {
      throw new NotFoundException('API token not found');
    }
    if (existing.revokedAt) {
      return { revoked: true, id: tokenId };
    }

    await this.prisma.apiToken.update({
      where: { id: tokenId },
      data: { revokedAt: new Date() },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'mcp.token_revoked',
      resourceType: 'api_token',
      resourceId: tokenId,
      metadata: { name: existing.name },
    });

    return { revoked: true, id: tokenId };
  }

  async verifyBearerToken(authHeader?: string): Promise<VerifiedMcpAuth> {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer MCP API token');
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken.startsWith('dm_mcp_') || rawToken.length < 24) {
      throw new UnauthorizedException('Invalid MCP API token format');
    }

    const tokenHash = this.crypto.sha256Hex(rawToken);
    const record = await this.prisma.apiToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, email: true, name: true, role: true, isActive: true },
        },
      },
    });

    if (!record || record.revokedAt || !record.user.isActive) {
      throw new UnauthorizedException('MCP API token is invalid or revoked');
    }
    if (record.expiresAt && record.expiresAt < new Date()) {
      throw new UnauthorizedException('MCP API token has expired');
    }

    // Fire-and-forget lastUsedAt update so MCP calls stay fast
    void this.prisma.apiToken
      .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);

    const scopes = record.scopes.filter((s): s is McpScope => s === 'read' || s === 'deploy');

    return {
      tokenId: record.id,
      tokenName: record.name,
      scopes,
      user: {
        id: record.user.id,
        email: record.user.email,
        name: record.user.name,
        role: record.user.role as UserRole,
        sessionId: `mcp:${record.id}`,
        csrfToken: '',
      },
    };
  }
}
