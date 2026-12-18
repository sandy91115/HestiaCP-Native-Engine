import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProjectsService } from './projects.service';

function createMockProjectsService(projectOverrides: Record<string, unknown> = {}) {
  const baseProject = {
    id: 'proj_1',
    serverId: 'srv_1',
    name: 'lyraengg.com',
    domain: 'lyraengg.com',
    hestiaUser: 'other-client',
    stackType: 'LARAVEL',
    runtimeKind: 'php',
    hestiaTemplate: 'deploymgr-laravel',
    phpVersion: '8.4',
    assignedPort: null,
    installCommand: null,
    buildCommand: null,
    startCommand: null,
    outputDirectory: null,
    sharedPaths: [],
    healthCheckPath: '/',
    autoDeploy: true,
    ...projectOverrides,
  };

  const prisma = {
    project: {
      findUnique: vi.fn().mockResolvedValue(baseProject),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockImplementation(async ({ data }) => ({ ...baseProject, ...data })),
    },
  };
  const broker = {
    runLaravelAction: vi.fn().mockResolvedValue({
      action: 'migrate',
      exitCode: 0,
      output: 'INFO  Running migrations.\n2026_12_18_create_hero_slides_table ... DONE',
    }),
    getAppLogs: vi.fn().mockResolvedValue({
      logs: '=== Apache / PHP Error Log ===\nNo fatal errors',
    }),
  };
  const crypto = { encrypt: vi.fn((s: string) => `enc:${s}`) };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const config = { get: vi.fn().mockReturnValue(undefined) };

  const service = new ProjectsService(
    prisma as never,
    crypto as never,
    broker as never,
    audit as never,
    config as never,
  );

  return { service, prisma, broker, audit };
}

const adminUser = {
  id: 'usr_1',
  email: 'admin@example.com',
  name: 'Admin',
  role: 'ADMIN' as const,
};

describe('ProjectsService — Laravel Quick Actions, Stack Presets & Runtime Logs', () => {
  it('executes allowlisted Laravel maintenance actions and records audit log', async () => {
    const { service, broker, audit } = createMockProjectsService();
    const res = await service.runLaravelAction(adminUser, 'proj_1', 'migrate');

    expect(res.exitCode).toBe(0);
    expect(res.output).toContain('Running migrations');
    expect(broker.runLaravelAction).toHaveBeenCalledWith({
      domain: 'lyraengg.com',
      hestiaUser: 'other-client',
      phpVersion: '8.4',
      action: 'migrate',
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'project.laravel_migrate',
        resourceId: 'proj_1',
      }),
    );
  });

  it('rejects Laravel maintenance actions on non-Laravel projects', async () => {
    const { service, broker } = createMockProjectsService({
      stackType: 'REACT_VITE',
      runtimeKind: 'static',
    });

    await expect(service.runLaravelAction(adminUser, 'proj_1', 'migrate')).rejects.toThrow(
      BadRequestException,
    );
    expect(broker.runLaravelAction).not.toHaveBeenCalled();
  });

  it('auto-fills Laravel preset defaults when switching stack from STATIC_HTML', async () => {
    const { service, prisma } = createMockProjectsService({
      stackType: 'STATIC_HTML',
      runtimeKind: 'static',
      hestiaTemplate: 'deploymgr-static',
    });

    await service.updateProject(adminUser, 'proj_1', { stackType: 'LARAVEL' });

    expect(prisma.project.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stackType: 'LARAVEL',
          runtimeKind: 'php',
          hestiaTemplate: 'deploymgr-laravel',
          outputDirectory: 'public',
          sharedPaths: ['storage'],
          installCommand: expect.stringContaining('composer install'),
        }),
      }),
    );
  });

  it('routes runtime logs to domain web/Laravel logs for PHP projects and journald for Node projects', async () => {
    const phpCtx = createMockProjectsService({
      runtimeKind: 'php',
      hestiaUser: 'LDMwebsite',
      assignedPort: null,
    });
    await phpCtx.service.getProjectRuntimeLogs(adminUser, 'proj_1');
    expect(phpCtx.broker.getAppLogs).toHaveBeenCalledWith('lyraengg.com', null, 150, 'LDMwebsite');

    const nodeCtx = createMockProjectsService({
      stackType: 'NESTJS',
      runtimeKind: 'node',
      hestiaUser: 'other-client',
      assignedPort: 4102,
    });
    await nodeCtx.service.getProjectRuntimeLogs(adminUser, 'proj_1');
    expect(nodeCtx.broker.getAppLogs).toHaveBeenCalledWith(
      'lyraengg.com',
      4102,
      150,
      'other-client',
    );
  });
});
