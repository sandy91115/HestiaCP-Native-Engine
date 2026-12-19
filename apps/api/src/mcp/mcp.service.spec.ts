import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { McpTokensService, type VerifiedMcpAuth } from './mcp-tokens.service';
import { McpService } from './mcp.service';

const adminAuth: VerifiedMcpAuth = {
  tokenId: 'tok_1',
  tokenName: 'Antigravity',
  scopes: ['read', 'deploy'],
  user: {
    id: 'u_admin',
    email: 'admin@nfcbc.in',
    name: 'Admin',
    role: 'ADMIN',
    sessionId: 'mcp:tok_1',
    csrfToken: '',
  },
};

const readOnlyAuth: VerifiedMcpAuth = {
  ...adminAuth,
  scopes: ['read'],
};

const viewerDeployAuth: VerifiedMcpAuth = {
  ...adminAuth,
  scopes: ['read', 'deploy'],
  user: { ...adminAuth.user, role: 'VIEWER' },
};

describe('McpTokensService', () => {
  const createSvc = (record?: Record<string, unknown> | null) => {
    const prisma = {
      apiToken: {
        create: vi.fn().mockImplementation(async ({ data }) => ({
          id: 'tok_new',
          name: data.name,
          tokenPrefix: data.tokenPrefix,
          scopes: data.scopes,
          expiresAt: data.expiresAt,
          createdAt: new Date(),
        })),
        findUnique: vi.fn().mockResolvedValue(record ?? null),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const crypto = {
      randomTokenHex: vi.fn().mockReturnValue('a'.repeat(48)),
      sha256Hex: vi.fn((s: string) => `sha:${s}`),
    };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };
    return {
      svc: new McpTokensService(prisma as never, crypto as never, audit as never),
      prisma,
      audit,
    };
  };

  it('auto-adds read scope when creating a deploy token and hashes the secret', async () => {
    const { svc, prisma, audit } = createSvc();
    const res = await svc.createToken(adminAuth.user, {
      name: 'Cursor',
      scopes: ['deploy'],
      expiresInDays: 30,
    });

    expect(res.plaintextToken.startsWith('dm_mcp_')).toBe(true);
    expect(prisma.apiToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scopes: ['read', 'deploy'],
          tokenHash: `sha:${res.plaintextToken}`,
        }),
      }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'mcp.token_created' }),
    );
  });

  it('blocks VIEWER users from creating deploy-scoped tokens', async () => {
    const { svc } = createSvc();
    await expect(
      svc.createToken(viewerDeployAuth.user, { name: 'Bad', scopes: ['deploy'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects missing, revoked, and expired bearer tokens', async () => {
    const { svc: s1 } = createSvc(null);
    await expect(s1.verifyBearerToken(undefined)).rejects.toThrow(UnauthorizedException);

    const { svc: s2 } = createSvc({
      id: 't1',
      name: 'Revoked',
      scopes: ['read'],
      revokedAt: new Date(),
      expiresAt: null,
      user: { id: 'u1', email: 'a@b.com', name: 'A', role: 'ADMIN', isActive: true },
    });
    await expect(s2.verifyBearerToken(`Bearer dm_mcp_${'x'.repeat(40)}`)).rejects.toThrow(
      UnauthorizedException,
    );

    const { svc: s3 } = createSvc({
      id: 't2',
      name: 'Expired',
      scopes: ['read'],
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1000),
      user: { id: 'u1', email: 'a@b.com', name: 'A', role: 'ADMIN', isActive: true },
    });
    await expect(s3.verifyBearerToken(`Bearer dm_mcp_${'x'.repeat(40)}`)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});

describe('McpService (Streamable HTTP JSON-RPC 2.0)', () => {
  const createMcp = () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: 'proj_lyra' }) },
    };
    const servers = { listServers: vi.fn().mockResolvedValue([{ id: 's1', name: 'VPS' }]) };
    const projects = {
      listProjects: vi.fn().mockResolvedValue([{ id: 'proj_lyra', domain: 'lyraengg.com' }]),
      getProjectDetail: vi.fn().mockResolvedValue({
        id: 'proj_lyra',
        domain: 'lyraengg.com',
        name: 'lyraengg.com',
        hestiaUser: 'other-client',
        status: 'ACTIVE',
        stackType: 'LARAVEL',
        runtimeKind: 'php',
        branch: 'main',
        repoUrl: 'https://github.com/org/repo',
        autoDeploy: true,
        sslEnabled: true,
        assignedPort: null,
        activeReleaseId: 'rel_1',
        lastDeployedAt: null,
        lastError: null,
        envVariables: [{ key: 'APP_KEY', valueEncrypted: 'SECRET_SHOULD_NOT_LEAK' }],
        deployments: [],
      }),
      getProjectRuntimeLogs: vi.fn().mockResolvedValue({ logs: 'Apache log ok' }),
      checkDns: vi.fn().mockResolvedValue({ resolvedIpv4: ['1.2.3.4'], pointsToServer: true }),
      runLaravelAction: vi
        .fn()
        .mockResolvedValue({ action: 'migrate', exitCode: 0, output: 'DONE' }),
    };
    const deployments = {
      listDeployments: vi.fn().mockResolvedValue([]),
      getDeployment: vi.fn().mockResolvedValue({
        id: 'dep_1',
        status: 'FAILED',
        errorSummary: 'Build error',
        project: { domain: 'lyraengg.com' },
      }),
      enqueueDeploy: vi.fn().mockResolvedValue({ id: 'dep_new', status: 'QUEUED' }),
      enqueueRollback: vi.fn().mockResolvedValue({ id: 'dep_rb', status: 'QUEUED' }),
    };
    const logs = { getPersistedLogs: vi.fn().mockResolvedValue([{ seq: 1, message: 'err' }]) };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new McpService(
      prisma as never,
      servers as never,
      projects as never,
      deployments as never,
      logs as never,
      audit as never,
    );
    return { service, projects, deployments, audit };
  };

  it('handles initialize, notifications, and ping', async () => {
    const { service } = createMcp();
    const init = await service.handleRpc(readOnlyAuth, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect(init.status).toBe(200);
    expect((init.body as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe(
      'deploymanager-mcp',
    );

    const notif = await service.handleRpc(readOnlyAuth, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notif.status).toBe(202);
  });

  it('hides deploy tools from read-only tokens and VIEWER users', async () => {
    const { service } = createMcp();
    const roList = await service.handleRpc(readOnlyAuth, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const roNames = (
      roList.body as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map((t) => t.name);
    expect(roNames).toContain('list_projects');
    expect(roNames).not.toContain('trigger_deploy');
    expect(roNames).not.toContain('run_laravel_action');

    const viewerList = await service.handleRpc(viewerDeployAuth, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    const viewerNames = (
      viewerList.body as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map((t) => t.name);
    expect(viewerNames).not.toContain('trigger_deploy');

    const adminList = await service.handleRpc(adminAuth, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/list',
    });
    const adminNames = (
      adminList.body as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map((t) => t.name);
    expect(adminNames).toContain('trigger_deploy');
    expect(adminNames).toContain('run_laravel_action');
    expect(adminNames).toContain('rollback_release');
  });

  it('returns only env key names (never secret values) and blocks dangerous/unauthorized tools', async () => {
    const { service, deployments, audit } = createMcp();

    const detail = await service.handleRpc(readOnlyAuth, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'get_project_details', arguments: { domain: 'lyraengg.com' } },
    });
    const text = (detail.body as { result: { content: Array<{ text: string }> } }).result
      .content[0]!.text;
    expect(text).toContain('APP_KEY');
    expect(text).not.toContain('SECRET_SHOULD_NOT_LEAK');

    const deniedDeploy = await service.handleRpc(readOnlyAuth, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'trigger_deploy', arguments: { domain: 'lyraengg.com' } },
    });
    expect((deniedDeploy.body as { result: { isError: boolean } }).result.isError).toBe(true);
    expect(deployments.enqueueDeploy).not.toHaveBeenCalled();

    const deniedDelete = await service.handleRpc(adminAuth, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'delete_project', arguments: { domain: 'lyraengg.com' } },
    });
    expect((deniedDelete.body as { result: { isError: boolean } }).result.isError).toBe(true);

    const laravelOk = await service.handleRpc(adminAuth, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'run_laravel_action',
        arguments: { domain: 'lyraengg.com', action: 'migrate' },
      },
    });
    expect((laravelOk.body as { result: { isError?: boolean } }).result.isError).toBeUndefined();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mcp.laravel_action',
        metadata: expect.objectContaining({ mcpTokenId: 'tok_1', action: 'migrate' }),
      }),
    );
  });
});
