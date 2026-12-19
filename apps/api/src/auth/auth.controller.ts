import { Body, Controller, Get, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { USER_ROLES } from '@deploymgr/shared';
import { AuthenticatedUser, CurrentUser, Public, Roles } from '../common/decorators';
import { PrismaService } from '../common/prisma.service';
import { SESSION_COOKIE_NAME } from './auth.guard';
import { AuthService } from './auth.service';

const setupSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(10).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const createTeamSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(8).max(128),
  role: z.enum(USER_ROLES),
});

const updateTeamSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
});

const memberAccessSchema = z.object({
  memberships: z.array(
    z.object({
      projectId: z.string().min(1),
      canDeploy: z.boolean().default(true),
      canEditEnv: z.boolean().default(false),
    }),
  ),
});

@Controller()
export class AuthController {
  private readonly cookieSecure: boolean;

  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.cookieSecure = this.config.get<string>('COOKIE_SECURE') === 'true';
  }

  private setSessionCookie(res: Response, rawToken: string, expiresAt: Date) {
    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  @Public()
  @Get('auth/session')
  async getSession(@Req() req: Request) {
    const needsSetup = await this.auth.needsSetup();
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      return { authenticated: false, needsSetup };
    }

    // Delegate session check cleanly without throwing on unauthenticated check
    const cryptoMod = await import('node:crypto');
    const tokenHash = cryptoMod.createHash('sha256').update(rawToken).digest('hex');
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: { select: { id: true, email: true, name: true, role: true, isActive: true } },
      },
    });

    if (!session || session.expiresAt < new Date() || !session.user.isActive) {
      return { authenticated: false, needsSetup };
    }

    return {
      authenticated: true,
      needsSetup: false,
      csrfToken: session.csrfToken,
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        role: session.user.role,
      },
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('auth/setup')
  async setup(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = setupSchema.parse(body);
    const result = await this.auth.setupInitialAdmin({
      ...parsed,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setSessionCookie(res, result.rawToken, result.expiresAt);
    return {
      authenticated: true,
      csrfToken: result.csrfToken,
      user: result.user,
    };
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('auth/login')
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = loginSchema.parse(body);
    const result = await this.auth.login({
      ...parsed,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    this.setSessionCookie(res, result.rawToken, result.expiresAt);
    return {
      authenticated: true,
      csrfToken: result.csrfToken,
      user: result.user,
    };
  }

  @Post('auth/logout')
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(user.sessionId, user.id, user.email, req.ip);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  }

  @Roles('ADMIN', 'OPERATOR')
  @Get('team/directory')
  listTeamDirectory() {
    return this.auth.listTeamDirectory();
  }

  @Roles('ADMIN')
  @Get('team')
  listTeam() {
    return this.auth.listTeam();
  }

  @Roles('ADMIN')
  @Post('team')
  createMember(@CurrentUser() actor: AuthenticatedUser, @Body() body: unknown) {
    const parsed = createTeamSchema.parse(body);
    return this.auth.createTeamMember(actor, parsed);
  }

  @Roles('ADMIN')
  @Patch('team/:id')
  updateMember(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = updateTeamSchema.parse(body);
    return this.auth.updateTeamMember(actor, id, parsed);
  }

  @Roles('ADMIN')
  @Get('team/:id/access')
  getMemberAccess(@Param('id') id: string) {
    return this.auth.getTeamMemberAccess(id);
  }

  @Roles('ADMIN')
  @Put('team/:id/access')
  setMemberAccess(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = memberAccessSchema.parse(body);
    return this.auth.setTeamMemberAccess(actor, id, parsed.memberships);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Get('audit-logs')
  async listAuditLogs() {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }
}
