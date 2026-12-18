import * as crypto from 'node:crypto';
import * as net from 'node:net';
import * as os from 'node:os';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  BrokerAction,
  BrokerDeployResult,
  BrokerExecuteDeployPayload,
  BrokerLaravelActionPayload,
  BrokerLaravelActionResult,
  BrokerProvisionDomainPayload,
  BrokerRequest,
  BrokerResponse,
  BrokerRollbackPayload,
  BrokerToggleSslPayload,
  HestiaDomainInfo,
  ServerTelemetry,
} from '@deploymgr/shared';

@Injectable()
export class BrokerClientService {
  private readonly logger = new Logger(BrokerClientService.name);
  private readonly mode: 'unix' | 'mock';
  private readonly socketPath: string;
  private readonly timeoutMs: number;

  // In-memory mock state used ONLY when BROKER_MODE=mock (local Windows/macOS dev)
  private readonly mockDomains = new Map<string, HestiaDomainInfo>([
    [
      'api.demo-client.local',
      {
        domain: 'api.demo-client.local',
        hestiaUser: 'admin',
        ip: '127.0.0.1',
        sslEnabled: true,
        sslForce: true,
        webTemplate: 'deploymgr-proxy',
        backendTemplate: 'PHP-8_3',
        proxyTemplate: 'deploymgr-proxy',
        diskUsageMb: 142,
        suspended: false,
        hasExistingContent: false,
      },
    ],
    [
      'shop.demo-client.local',
      {
        domain: 'shop.demo-client.local',
        hestiaUser: 'admin',
        ip: '127.0.0.1',
        sslEnabled: true,
        sslForce: true,
        webTemplate: 'deploymgr-laravel',
        backendTemplate: 'PHP-8_3',
        proxyTemplate: 'deploymgr-laravel',
        diskUsageMb: 280,
        suspended: false,
        hasExistingContent: true,
      },
    ],
  ]);

  constructor(private readonly config: ConfigService) {
    const rawMode = this.config.get<string>('BROKER_MODE') ?? 'mock';
    this.mode = rawMode === 'unix' ? 'unix' : 'mock';
    this.socketPath = this.config.get<string>('BROKER_SOCKET_PATH') ?? '/run/deploymgr/broker.sock';
    this.timeoutMs = Number(this.config.get<string>('BROKER_TIMEOUT_MS') ?? 600_000);
    this.logger.log(`Initialized HestiaCP BrokerClient in "${this.mode}" mode`);
  }

  getMode(): 'unix' | 'mock' {
    return this.mode;
  }

  async call<TRes, TReq = unknown>(action: BrokerAction, payload: TReq): Promise<TRes> {
    if (this.mode === 'mock') {
      return this.handleMock<TRes>(action, payload as Record<string, unknown>);
    }

    const req: BrokerRequest<TReq> = {
      id: crypto.randomUUID(),
      action,
      payload,
    };

    return new Promise<TRes>((resolve, reject) => {
      const socket = net.createConnection(this.socketPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          socket.destroy();
          reject(new Error(`Broker action "${action}" timed out after ${this.timeoutMs}ms`));
        }
      }, this.timeoutMs);

      socket.on('connect', () => {
        socket.write(`${JSON.stringify(req)}\n`);
      });

      socket.on('data', (chunk: Buffer) => {
        buffer += chunk.toString('utf8');
        const nl = buffer.indexOf('\n');
        if (nl !== -1) {
          const rawLine = buffer.slice(0, nl).trim();
          settled = true;
          clearTimeout(timer);
          socket.end();
          try {
            const res = JSON.parse(rawLine) as BrokerResponse<TRes>;
            if (res.ok) resolve(res.data as TRes);
            else reject(new Error(res.error || `Broker rejected action "${action}"`));
          } catch (err) {
            reject(err instanceof Error ? err : new Error('Invalid JSON response from broker'));
          }
        }
      });

      socket.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Unix broker connection failed (${this.socketPath}): ${err.message}`));
        }
      });

      socket.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`Unix broker closed connection before replying to "${action}"`));
        }
      });
    });
  }

  ping() {
    return this.call<{ pong: boolean; pid: number }>('ping', {});
  }

  getTelemetry() {
    return this.call<ServerTelemetry>('get_telemetry', {});
  }

  listHestiaUsers() {
    return this.call<string[]>('list_hestia_users', {});
  }

  listDomains() {
    return this.call<HestiaDomainInfo[]>('list_domains', {});
  }

  provisionDomain(payload: BrokerProvisionDomainPayload) {
    return this.call<{ created: boolean; sslEnabled: boolean }>('provision_domain', payload);
  }

  enableSsl(payload: BrokerToggleSslPayload) {
    return this.call<{ sslEnabled: boolean }>('enable_ssl', payload);
  }

  checkDns(domain: string) {
    return this.call<{
      domain: string;
      resolvedIpv4: string[];
      serverIpv4: string[];
      pointsToServer: boolean;
    }>('check_dns', { domain });
  }

  executeDeploy(payload: BrokerExecuteDeployPayload) {
    return this.call<BrokerDeployResult>('execute_deploy', payload);
  }

  rollbackRelease(payload: BrokerRollbackPayload) {
    return this.call<{ rolledBackTo: string; activePort: number | null }>(
      'rollback_release',
      payload,
    );
  }

  restartApp(domain: string, port: number) {
    return this.call<{ restarted: boolean }>('restart_app', { domain, port });
  }

  getAppLogs(domain: string, port: number | null, lines = 150, hestiaUser?: string) {
    return this.call<{ logs: string }>('get_app_logs', { domain, port, lines, hestiaUser });
  }

  runLaravelAction(payload: BrokerLaravelActionPayload) {
    return this.call<BrokerLaravelActionResult>('run_laravel_action', payload);
  }

  private async handleMock<TRes>(
    action: BrokerAction,
    payload: Record<string, unknown>,
  ): Promise<TRes> {
    switch (action) {
      case 'ping':
        return { pong: true, pid: process.pid } as TRes;

      case 'get_telemetry': {
        const telemetry: ServerTelemetry = {
          hostname: `${os.hostname()} (mock-hestia)`,
          osName: 'Ubuntu 24.04.2 LTS (Simulated Local Mode)',
          hestiaVersion: '1.10.10',
          cpuCores: os.cpus().length,
          loadAvg1m: 0.24,
          loadAvg5m: 0.31,
          loadAvg15m: 0.28,
          memoryTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
          memoryFreeMb: Math.round(os.freemem() / (1024 * 1024)),
          diskTotalMb: 102400,
          diskFreeMb: 68420,
          diskUsagePercent: 33,
          uptimeSeconds: Math.floor(os.uptime()),
          runtimes: {
            phpVersions: ['8.2', '8.3', '8.4'],
            nodeVersion: process.version,
            npmVersion: '11.0.0',
            pnpmVersion: '10.10.0',
            composerVersion: 'Composer version 2.8.4',
            gitVersion: 'git version 2.45.0',
            pythonVersion: 'Python 3.12.3',
          },
          services: {
            nginx: 'active',
            apache2: 'active',
            mariadb: 'active',
            postgresql: 'active',
            'redis-server': 'active',
            hestia: 'active',
          },
        };
        return telemetry as TRes;
      }

      case 'list_hestia_users':
        return ['admin', 'agency', 'clients'] as TRes;

      case 'list_domains':
        return Array.from(this.mockDomains.values()) as TRes;

      case 'provision_domain': {
        const domain = String(payload['domain']);
        const hestiaUser = String(payload['hestiaUser']);
        const enableSsl = Boolean(payload['enableSsl']);
        this.mockDomains.set(domain, {
          domain,
          hestiaUser,
          ip: '127.0.0.1',
          sslEnabled: enableSsl,
          sslForce: enableSsl,
          webTemplate: 'default',
          backendTemplate: 'PHP-8_3',
          proxyTemplate: 'default',
          diskUsageMb: 1,
          suspended: false,
          hasExistingContent: false,
        });
        return { created: true, sslEnabled: enableSsl } as TRes;
      }

      case 'enable_ssl': {
        const domain = String(payload['domain']);
        const existing = this.mockDomains.get(domain);
        if (existing) {
          existing.sslEnabled = true;
          existing.sslForce = true;
        }
        return { sslEnabled: true } as TRes;
      }

      case 'check_dns':
        return {
          domain: String(payload['domain']),
          resolvedIpv4: ['127.0.0.1'],
          serverIpv4: ['127.0.0.1'],
          pointsToServer: true,
        } as TRes;

      case 'execute_deploy': {
        const p = payload as unknown as BrokerExecuteDeployPayload;
        const sha = crypto.randomBytes(20).toString('hex');
        const now = () => new Date().toISOString();
        const activePort =
          p.runtimeKind === 'node' ? (p.standbyPort ?? p.assignedPort ?? 4100) : null;
        const result: BrokerDeployResult = {
          commitSha: sha,
          commitMessage: `Deploy ${p.branch} (${p.stackType})`,
          commitAuthor: 'Mock Git Runner',
          releasePath: `/home/${p.hestiaUser}/web/${p.domain}/deploymgr/releases/${p.releaseId}`,
          activePort,
          detectedStack: p.stackType,
          stageTimingsMs: {
            PREFLIGHT: 120,
            CLONING: 480,
            DETECTING: 40,
            PREPARING_RELEASE: 90,
            INSTALLING: 650,
            BUILDING: 920,
            HEALTH_CHECK: 240,
            SWITCHING_TRAFFIC: 110,
            CLEANUP: 50,
          },
          logs: [
            {
              stage: 'PREFLIGHT',
              level: 'info',
              message: `[mock] Verified Hestia workspace for ${p.domain}`,
              ts: now(),
            },
            {
              stage: 'CLONING',
              level: 'info',
              message: `[mock] Cloned ${p.repoUrl} @ ${p.branch} (${sha.slice(0, 10)})`,
              ts: now(),
            },
            {
              stage: 'DETECTING',
              level: 'info',
              message: `[mock] Stack confirmed: ${p.stackType} (${p.runtimeKind})`,
              ts: now(),
            },
            {
              stage: 'PREPARING_RELEASE',
              level: 'info',
              message: `[mock] Injected ${Object.keys(p.envVars).length} encrypted env var(s)`,
              ts: now(),
            },
            ...(p.installCommand
              ? [
                  {
                    stage: 'INSTALLING',
                    level: 'info' as const,
                    message: `[mock] Ran: ${p.installCommand}`,
                    ts: now(),
                  },
                ]
              : []),
            ...(p.buildCommand
              ? [
                  {
                    stage: 'BUILDING',
                    level: 'info' as const,
                    message: `[mock] Ran: ${p.buildCommand}`,
                    ts: now(),
                  },
                ]
              : []),
            {
              stage: 'HEALTH_CHECK',
              level: 'info',
              message: `[mock] Health check HTTP 200 OK on ${p.healthCheckPath}`,
              ts: now(),
            },
            {
              stage: 'SWITCHING_TRAFFIC',
              level: 'info',
              message:
                p.runtimeKind === 'node'
                  ? `[mock] Blue-Green Nginx swap active on port ${activePort}`
                  : `[mock] Atomic symlink switched to release ${p.releaseId}`,
              ts: now(),
            },
          ],
        };
        return result as TRes;
      }

      case 'rollback_release': {
        const p = payload as unknown as BrokerRollbackPayload;
        return { rolledBackTo: p.targetReleaseId, activePort: p.assignedPort } as TRes;
      }

      case 'restart_app':
        return { restarted: true } as TRes;

      case 'get_app_logs':
        return {
          logs: `[mock journald] Service ${String(payload['domain'])} listening cleanly on 127.0.0.1:${String(payload['port'])}\n[mock journald] GET /health 200 1.4ms`,
        } as TRes;

      case 'run_laravel_action': {
        const action = String(payload['action'] ?? 'migrate');
        return {
          action,
          exitCode: 0,
          output: `[mock artisan] Executed Laravel action "${action}" on ${String(payload['domain'])} successfully.`,
        } as TRes;
      }

      default:
        throw new Error(`Unsupported mock action: ${String(action)}`);
    }
  }
}
