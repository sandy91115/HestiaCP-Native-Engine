import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

function createMockAuthService(overrides: { user?: Record<string, unknown> | null } = {}) {
  const defaultUser = {
    id: 'usr_dev',
    email: 'dev@ldm.com',
    name: 'Preeti Rawat',
    role: 'DEVELOPER',
    isActive: true,
  };
  const foundUser = overrides.user === undefined ? defaultUser : overrides.user;

  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(foundUser),
      update: vi.fn().mockImplementation(async ({ data }) => ({ ...foundUser, ...data })),
    },
    session: {
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    project: {
      findMany: vi.fn().mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]),
    },
    projectMember: {
      deleteMany: vi.fn().mockReturnValue('del'),
      create: vi.fn().mockImplementation((args) => args),
      findMany: vi
        .fn()
        .mockResolvedValue([{ projectId: 'p1', canDeploy: true, canEditEnv: false }]),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  };

  const crypto = {
    hashPassword: vi.fn().mockResolvedValue('scrypt$hashed'),
  };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const config = { get: vi.fn().mockReturnValue('12') };

  const service = new AuthService(
    prisma as never,
    crypto as never,
    audit as never,
    config as never,
  );

  return { service, prisma, crypto, audit };
}

const adminActor = { id: 'usr_admin', email: 'admin@nfcbc.in', sessionId: 'sess_current' };

describe('AuthService — Team Role, Password Reset & Domain Permissions', () => {
  it('blocks an admin from deactivating or downgrading their own account', async () => {
    const { service } = createMockAuthService({
      user: {
        id: 'usr_admin',
        email: 'admin@nfcbc.in',
        name: 'Admin',
        role: 'ADMIN',
        isActive: true,
      },
    });

    await expect(
      service.updateTeamMember(adminActor, 'usr_admin', { isActive: false }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateTeamMember(adminActor, 'usr_admin', { role: 'DEVELOPER' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('hashes reset password, revokes sessions, and logs passwordReset in audit trail', async () => {
    const { service, prisma, crypto, audit } = createMockAuthService();

    await service.updateTeamMember(adminActor, 'usr_dev', {
      role: 'OPERATOR',
      password: 'newStrongPassword123',
    });

    expect(crypto.hashPassword).toHaveBeenCalledWith('newStrongPassword123');
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'OPERATOR', passwordHash: 'scrypt$hashed' }),
      }),
    );
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'usr_dev' } });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'team.user_updated',
        metadata: expect.objectContaining({ role: 'OPERATOR', passwordReset: true }),
      }),
    );
  });

  it('preserves the active admin session when resetting own password', async () => {
    const { service, prisma } = createMockAuthService({
      user: {
        id: 'usr_admin',
        email: 'admin@nfcbc.in',
        name: 'Admin',
        role: 'ADMIN',
        isActive: true,
      },
    });

    await service.updateTeamMember(adminActor, 'usr_admin', { password: 'myNewPassword99' });

    expect(prisma.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'usr_admin', id: { not: 'sess_current' } },
    });
  });

  it('deduplicates project permissions, updates transactionally, and rejects missing projects', async () => {
    const { service, prisma, audit } = createMockAuthService();

    const res = await service.setTeamMemberAccess(adminActor, 'usr_dev', [
      { projectId: 'p1', canDeploy: true, canEditEnv: false },
      { projectId: 'p1', canDeploy: true, canEditEnv: true },
    ]);

    expect(res.memberships).toEqual([{ projectId: 'p1', canDeploy: true, canEditEnv: true }]);
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'team.permissions_updated',
        metadata: { email: 'dev@ldm.com', projectCount: 1 },
      }),
    );

    await expect(
      service.setTeamMemberAccess(adminActor, 'usr_dev', [
        { projectId: 'missing_proj', canDeploy: true, canEditEnv: false },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when fetching access for an unknown user', async () => {
    const { service } = createMockAuthService({ user: null });
    await expect(service.getTeamMemberAccess('nope')).rejects.toThrow(NotFoundException);
  });
});
