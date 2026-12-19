import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UserRole } from '@deploymgr/shared';
import { AuditService } from '../common/audit.service';
import { CryptoService } from '../common/crypto.service';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class AuthService {
  private readonly sessionTtlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {
    const hours = Number(this.config.get<string>('SESSION_TTL_HOURS') ?? 12);
    this.sessionTtlMs = Math.max(1, hours) * 60 * 60 * 1000;
  }

  async needsSetup(): Promise<boolean> {
    const count = await this.prisma.user.count();
    return count === 0;
  }

  async setupInitialAdmin(input: {
    email: string;
    name: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const existing = await this.prisma.user.count();
    if (existing > 0) {
      throw new ConflictException('Initial admin setup has already been completed');
    }
    if (input.password.length < 10) {
      throw new BadRequestException('Admin password must be at least 10 characters');
    }

    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.crypto.hashPassword(input.password);

    const user = await this.prisma.user.create({
      data: {
        email,
        name: input.name.trim(),
        passwordHash,
        role: 'ADMIN',
        lastLoginAt: new Date(),
      },
    });

    // Ensure a default local server record exists for first-run experience
    await this.prisma.server.upsert({
      where: { slug: 'local-primary' },
      update: {},
      create: {
        slug: 'local-primary',
        name: 'Primary HestiaCP VPS',
        hostname: 'localhost',
        connectorType: 'local-unix',
        status: 'ONLINE',
      },
    });

    const session = await this.createSession(user.id, input.ipAddress, input.userAgent);
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.initial_setup',
      resourceType: 'user',
      resourceId: user.id,
      ipAddress: input.ipAddress,
    });

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      rawToken: session.rawToken,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    };
  }

  async login(input: { email: string; password: string; ipAddress?: string; userAgent?: string }) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const valid = await this.crypto.verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const session = await this.createSession(user.id, input.ipAddress, input.userAgent);
    await this.audit.log({
      actorId: user.id,
      actorEmail: user.email,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: session.id,
      ipAddress: input.ipAddress,
    });

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      rawToken: session.rawToken,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    };
  }

  async logout(sessionId: string, actorId: string, actorEmail: string, ipAddress?: string) {
    await this.prisma.session.delete({ where: { id: sessionId } }).catch(() => undefined);
    await this.audit.log({
      actorId,
      actorEmail,
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: sessionId,
      ipAddress,
    });
  }

  private async createSession(userId: string, ipAddress?: string, userAgent?: string) {
    const rawToken = this.crypto.randomTokenHex(32);
    const tokenHash = this.crypto.sha256Hex(rawToken);
    const csrfToken = this.crypto.randomTokenHex(24);
    const expiresAt = new Date(Date.now() + this.sessionTtlMs);

    const session = await this.prisma.session.create({
      data: {
        userId,
        tokenHash,
        csrfToken,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent?.slice(0, 250) ?? null,
        expiresAt,
      },
    });

    // Opportunistic expired session cleanup
    void this.prisma.session
      .deleteMany({ where: { expiresAt: { lt: new Date() } } })
      .catch(() => undefined);

    return { id: session.id, rawToken, csrfToken, expiresAt };
  }

  async listTeam() {
    return this.prisma.user.findMany({
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        _count: { select: { projectMembers: true } },
      },
    });
  }

  async createTeamMember(
    actor: { id: string; email: string },
    input: { email: string; name: string; password: string; role: UserRole },
  ) {
    if (input.password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }
    const email = input.email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('A user with this email already exists');

    const passwordHash = await this.crypto.hashPassword(input.password);
    const created = await this.prisma.user.create({
      data: {
        email,
        name: input.name.trim(),
        passwordHash,
        role: input.role,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'team.user_created',
      resourceType: 'user',
      resourceId: created.id,
      metadata: { email: created.email, role: created.role },
    });

    return created;
  }

  async listTeamDirectory() {
    return this.prisma.user.findMany({
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
      },
    });
  }

  async updateTeamMember(
    actor: { id: string; email: string; sessionId?: string },
    userId: string,
    input: { role?: UserRole; isActive?: boolean; password?: string; name?: string },
  ) {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) throw new NotFoundException('User not found');

    if (userId === actor.id && input.isActive === false) {
      throw new BadRequestException('You cannot deactivate your own account');
    }
    if (userId === actor.id && input.role && input.role !== 'ADMIN') {
      throw new BadRequestException('You cannot downgrade your own admin role');
    }

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data['name'] = input.name.trim();
    if (input.role !== undefined) data['role'] = input.role;
    if (input.isActive !== undefined) data['isActive'] = input.isActive;
    if (input.password) {
      if (input.password.length < 8) {
        throw new BadRequestException('Password must be at least 8 characters');
      }
      data['passwordHash'] = await this.crypto.hashPassword(input.password);
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        _count: { select: { projectMembers: true } },
      },
    });

    if (input.isActive === false) {
      await this.prisma.session.deleteMany({ where: { userId } });
    } else if (input.password) {
      await this.prisma.session.deleteMany({
        where:
          userId === actor.id && actor.sessionId
            ? { userId, id: { not: actor.sessionId } }
            : { userId },
      });
    }

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'team.user_updated',
      resourceType: 'user',
      resourceId: userId,
      metadata: {
        role: updated.role,
        isActive: updated.isActive,
        passwordReset: Boolean(input.password),
      },
    });

    return updated;
  }

  async getTeamMemberAccess(userId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!existing) throw new NotFoundException('User not found');

    const memberships = await this.prisma.projectMember.findMany({
      where: { userId },
      select: {
        projectId: true,
        canDeploy: true,
        canEditEnv: true,
      },
    });

    return { user: existing, memberships };
  }

  async setTeamMemberAccess(
    actor: { id: string; email: string },
    userId: string,
    memberships: Array<{ projectId: string; canDeploy: boolean; canEditEnv: boolean }>,
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!existing) throw new NotFoundException('User not found');

    const deduped = Array.from(new Map(memberships.map((m) => [m.projectId, m])).values());

    if (deduped.length > 0) {
      const validProjects = await this.prisma.project.findMany({
        where: { id: { in: deduped.map((m) => m.projectId) } },
        select: { id: true },
      });
      const validIds = new Set(validProjects.map((p) => p.id));
      for (const m of deduped) {
        if (!validIds.has(m.projectId)) {
          throw new BadRequestException(`Project "${m.projectId}" does not exist`);
        }
      }
    }

    await this.prisma.$transaction([
      this.prisma.projectMember.deleteMany({ where: { userId } }),
      ...deduped.map((m) =>
        this.prisma.projectMember.create({
          data: {
            userId,
            projectId: m.projectId,
            canDeploy: m.canDeploy,
            canEditEnv: m.canEditEnv,
          },
        }),
      ),
    ]);

    await this.audit.log({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'team.permissions_updated',
      resourceType: 'user',
      resourceId: userId,
      metadata: { email: existing.email, projectCount: deduped.length },
    });

    return { userId, memberships: deduped };
  }
}
