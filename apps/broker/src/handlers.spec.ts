import * as fs from 'node:fs/promises';
import * as path from 'node:path';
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

  it('rejects non-allowlisted Laravel maintenance actions', async () => {
    const res = await dispatchBrokerRequest({
      id: '4',
      action: 'run_laravel_action',
      payload: {
        domain: 'example.com',
        hestiaUser: 'other-client',
        phpVersion: '8.3',
        action: 'migrate; rm -rf /',
      },
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('VALIDATION_ERROR');
  });

  it('accepts mixed-case HestiaCP usernames and portless web logs in get_app_logs', async () => {
    const res = await dispatchBrokerRequest({
      id: '5',
      action: 'get_app_logs',
      payload: {
        domain: 'coloradsmedia.com',
        port: null,
        hestiaUser: 'LDMwebsite',
        lines: 50,
      },
    });
    expect(res.ok).toBe(true);
    expect((res.data as { logs: string }).logs).toContain('coloradsmedia.com');
  });

  it('keeps Apache 2.4.64+ SNI directives and LF endings in deploymgr-laravel.stpl', async () => {
    const tplPath = path.resolve(
      __dirname,
      '../../../infra/hestia/templates/deploymgr-laravel.stpl',
    );
    const raw = await fs.readFile(tplPath, 'utf8');
    expect(raw.includes('\r\n')).toBe(false);
    expect(raw.match(/proxy_ssl_server_name on;/g)?.length).toBeGreaterThanOrEqual(2);
    expect(raw.match(/proxy_ssl_name \$host;/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
