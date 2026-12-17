import { describe, expect, it } from 'vitest';
import { dispatchBrokerRequest } from './handlers';

describe('Broker RPC Security Allowlist & Validation', () => {
  it('handles ping cleanly', async () => {
    const res = await dispatchBrokerRequest({ id: '1', action: 'ping', payload: {} });
    expect(res.ok).toBe(true);
  });

  it('rejects unknown actions outside the strict allowlist', async () => {
    const res = await dispatchBrokerRequest({
      id: '2',
      action: 'exec_shell' as never,
      payload: { cmd: 'whoami' },
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('UNKNOWN_ACTION');
  });

  it('blocks command injection and path traversal in deploy payload', async () => {
    const res = await dispatchBrokerRequest({
      id: '3',
      action: 'execute_deploy',
      payload: {
        projectId: 'p1',
        deploymentId: 'd1',
        releaseId: '../etc',
        domain: 'evil.com;id',
        hestiaUser: 'root',
        stackType: 'NODE_APP',
        runtimeKind: 'node',
        hestiaTemplate: 'deploymgr-proxy',
        repoUrl: 'file:///etc/passwd',
        branch: '--upload-pack=bad',
        rootDirectory: '../../etc',
        installCommand: null,
        buildCommand: null,
        startCommand: 'node index.js',
        outputDirectory: null,
        phpVersion: null,
        sharedPaths: [],
        envVars: {},
        assignedPort: 80,
        standbyPort: null,
        healthCheckPath: 'no-leading-slash',
        healthCheckTimeoutSec: 30,
        runLaravelMigrations: false,
        buildMemoryMb: 1024,
        buildTimeoutMs: 60_000,
        keepReleases: 5,
      },
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('VALIDATION_ERROR');
  });
});
