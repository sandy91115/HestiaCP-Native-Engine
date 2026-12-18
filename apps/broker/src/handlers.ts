import { z } from 'zod';
import {
  type BrokerRequest,
  type BrokerResponse,
  domainSchema,
  gitBranchSchema,
  gitRepoUrlSchema,
  healthPathSchema,
  HESTIA_TEMPLATES,
  hestiaUserSchema,
  LARAVEL_MAINTENANCE_ACTIONS,
  phpVersionSchema,
  portSchema,
  releaseIdSchema,
  rootDirectorySchema,
  RUNTIME_KINDS,
  STACK_TYPES,
} from '@deploymgr/shared';
import {
  executeHestiaDeploy,
  executeHestiaRollback,
  getDomainWebLogs,
  getSystemdAppLogs,
  restartSystemdApp,
  runLaravelMaintenanceAction,
} from './deployer';
import {
  checkDomainDns,
  enableHestiaSsl,
  listHestiaDomains,
  listHestiaUsers,
  provisionHestiaDomain,
} from './hestia';
import { collectServerTelemetry } from './telemetry';

const provisionPayloadSchema = z.object({
  hestiaUser: hestiaUserSchema,
  domain: domainSchema,
  enableSsl: z.boolean().default(true),
  phpVersion: phpVersionSchema.optional(),
});

const sslPayloadSchema = z.object({
  hestiaUser: hestiaUserSchema,
  domain: domainSchema,
});

const dnsPayloadSchema = z.object({
  domain: domainSchema,
});

const deployPayloadSchema = z.object({
  projectId: z.string().min(1).max(64),
  deploymentId: z.string().min(1).max(64),
  releaseId: releaseIdSchema,
  domain: domainSchema,
  hestiaUser: hestiaUserSchema,
  stackType: z.enum(STACK_TYPES),
  runtimeKind: z.enum(RUNTIME_KINDS),
  hestiaTemplate: z.enum(HESTIA_TEMPLATES),
  repoUrl: gitRepoUrlSchema,
  branch: gitBranchSchema,
  rootDirectory: rootDirectorySchema,
  httpAuthToken: z.string().max(4096).optional(),
  sshPrivateKey: z.string().max(16384).optional(),
  installCommand: z.string().max(1000).nullable(),
  buildCommand: z.string().max(1000).nullable(),
  startCommand: z.string().max(1000).nullable(),
  outputDirectory: z.string().max(200).nullable(),
  phpVersion: phpVersionSchema.nullable(),
  sharedPaths: z.array(z.string().max(200)).max(20),
  envVars: z.record(z.string(), z.string()),
  assignedPort: portSchema.nullable(),
  standbyPort: portSchema.nullable(),
  healthCheckPath: healthPathSchema,
  healthCheckTimeoutSec: z.number().int().min(5).max(180),
  runLaravelMigrations: z.boolean(),
  buildMemoryMb: z.number().int().min(512).max(8192),
  buildTimeoutMs: z.number().int().min(10_000).max(1_200_000),
  keepReleases: z.number().int().min(2).max(20),
});

const rollbackPayloadSchema = z.object({
  domain: domainSchema,
  hestiaUser: hestiaUserSchema,
  targetReleaseId: releaseIdSchema,
  runtimeKind: z.enum(RUNTIME_KINDS),
  hestiaTemplate: z.enum(HESTIA_TEMPLATES),
  outputDirectory: z.string().max(200).nullable(),
  phpVersion: phpVersionSchema.nullable(),
  startCommand: z.string().max(1000).nullable(),
  assignedPort: portSchema.nullable(),
  healthCheckPath: healthPathSchema,
});

const appUnitPayloadSchema = z.object({
  domain: domainSchema,
  port: portSchema,
  lines: z.number().int().min(10).max(500).optional(),
});

const appLogsPayloadSchema = z.object({
  domain: domainSchema,
  port: portSchema.nullable().optional(),
  hestiaUser: hestiaUserSchema.optional(),
  lines: z.number().int().min(10).max(500).optional(),
});

const laravelActionPayloadSchema = z.object({
  domain: domainSchema,
  hestiaUser: hestiaUserSchema,
  phpVersion: phpVersionSchema.nullable(),
  action: z.enum(LARAVEL_MAINTENANCE_ACTIONS),
});

export async function dispatchBrokerRequest(req: BrokerRequest): Promise<BrokerResponse> {
  try {
    switch (req.action) {
      case 'ping':
        return { id: req.id, ok: true, data: { pong: true, pid: process.pid } };

      case 'get_telemetry':
        return { id: req.id, ok: true, data: await collectServerTelemetry() };

      case 'list_hestia_users':
        return { id: req.id, ok: true, data: await listHestiaUsers() };

      case 'list_domains':
        return { id: req.id, ok: true, data: await listHestiaDomains() };

      case 'provision_domain': {
        const payload = provisionPayloadSchema.parse(req.payload);
        return { id: req.id, ok: true, data: await provisionHestiaDomain(payload) };
      }

      case 'enable_ssl': {
        const payload = sslPayloadSchema.parse(req.payload);
        await enableHestiaSsl(payload.hestiaUser, payload.domain);
        return { id: req.id, ok: true, data: { sslEnabled: true } };
      }

      case 'check_dns': {
        const payload = dnsPayloadSchema.parse(req.payload);
        return { id: req.id, ok: true, data: await checkDomainDns(payload.domain) };
      }

      case 'execute_deploy': {
        const payload = deployPayloadSchema.parse(req.payload);
        return { id: req.id, ok: true, data: await executeHestiaDeploy(payload) };
      }

      case 'rollback_release': {
        const payload = rollbackPayloadSchema.parse(req.payload);
        return { id: req.id, ok: true, data: await executeHestiaRollback(payload) };
      }

      case 'restart_app': {
        const payload = appUnitPayloadSchema.parse(req.payload);
        await restartSystemdApp(payload.domain, payload.port);
        return { id: req.id, ok: true, data: { restarted: true } };
      }

      case 'get_app_logs': {
        const payload = appLogsPayloadSchema.parse(req.payload);
        const output = payload.port
          ? await getSystemdAppLogs(payload.domain, payload.port, payload.lines)
          : await getDomainWebLogs(payload.domain, payload.hestiaUser, payload.lines);
        return { id: req.id, ok: true, data: { logs: output } };
      }

      case 'run_laravel_action': {
        const payload = laravelActionPayloadSchema.parse(req.payload);
        return { id: req.id, ok: true, data: await runLaravelMaintenanceAction(payload) };
      }

      default:
        return {
          id: req.id,
          ok: false,
          code: 'UNKNOWN_ACTION',
          error: `Action "${String(req.action)}" is not in broker allowlist`,
        };
    }
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      return {
        id: req.id,
        ok: false,
        code: 'VALIDATION_ERROR',
        error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      };
    }
    return {
      id: req.id,
      ok: false,
      code: 'BROKER_ERROR',
      error: err instanceof Error ? err.message : 'Unexpected broker error',
    };
  }
}
