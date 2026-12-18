import type { HestiaTemplate, RuntimeKind, StackType } from './enums';

export interface HestiaDomainInfo {
  domain: string;
  hestiaUser: string;
  ip: string;
  sslEnabled: boolean;
  sslForce: boolean;
  webTemplate: string;
  backendTemplate: string;
  proxyTemplate: string;
  diskUsageMb: number;
  suspended: boolean;
  hasExistingContent: boolean;
}

export interface ServerTelemetry {
  hostname: string;
  osName: string;
  hestiaVersion: string;
  cpuCores: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  memoryTotalMb: number;
  memoryFreeMb: number;
  diskTotalMb: number;
  diskFreeMb: number;
  diskUsagePercent: number;
  uptimeSeconds: number;
  runtimes: {
    phpVersions: string[];
    nodeVersion: string | null;
    npmVersion: string | null;
    pnpmVersion: string | null;
    composerVersion: string | null;
    gitVersion: string | null;
    pythonVersion: string | null;
  };
  services: Record<string, 'active' | 'inactive' | 'unknown'>;
}

export interface BrokerExecuteDeployPayload {
  projectId: string;
  deploymentId: string;
  releaseId: string;
  domain: string;
  hestiaUser: string;
  stackType: StackType;
  runtimeKind: RuntimeKind;
  hestiaTemplate: HestiaTemplate;
  repoUrl: string;
  branch: string;
  rootDirectory: string;
  /** Optional temporary auth header (GitHub App installation token or PAT) */
  httpAuthToken?: string;
  /** Optional decrypted ED25519 private key for SSH cloning */
  sshPrivateKey?: string;
  installCommand: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  outputDirectory: string | null;
  phpVersion: string | null;
  sharedPaths: string[];
  envVars: Record<string, string>;
  assignedPort: number | null;
  standbyPort: number | null;
  healthCheckPath: string;
  healthCheckTimeoutSec: number;
  runLaravelMigrations: boolean;
  buildMemoryMb: number;
  buildTimeoutMs: number;
  keepReleases: number;
}

export interface BrokerDeployResult {
  commitSha: string;
  commitMessage: string;
  commitAuthor: string;
  releasePath: string;
  activePort: number | null;
  detectedStack?: StackType;
  adoptedPlan?: {
    stackType: StackType;
    runtimeKind: RuntimeKind;
    hestiaTemplate: HestiaTemplate;
    installCommand: string | null;
    buildCommand: string | null;
    startCommand: string | null;
    outputDirectory: string | null;
    sharedPaths: string[];
  };
  stageTimingsMs: Record<string, number>;
  logs: Array<{ stage: string; level: 'info' | 'warn' | 'error'; message: string; ts: string }>;
}

export interface BrokerRollbackPayload {
  domain: string;
  hestiaUser: string;
  targetReleaseId: string;
  runtimeKind: RuntimeKind;
  hestiaTemplate: HestiaTemplate;
  outputDirectory: string | null;
  phpVersion: string | null;
  startCommand: string | null;
  assignedPort: number | null;
  healthCheckPath: string;
}

export interface BrokerProvisionDomainPayload {
  hestiaUser: string;
  domain: string;
  enableSsl: boolean;
  phpVersion?: string;
}

export interface BrokerToggleSslPayload {
  hestiaUser: string;
  domain: string;
}

export const LARAVEL_MAINTENANCE_ACTIONS = [
  'migrate',
  'cache_clear',
  'seed',
  'storage_link',
] as const;

export type LaravelMaintenanceAction = (typeof LARAVEL_MAINTENANCE_ACTIONS)[number];

export interface BrokerLaravelActionPayload {
  domain: string;
  hestiaUser: string;
  phpVersion: string | null;
  action: LaravelMaintenanceAction;
}

export interface BrokerLaravelActionResult {
  action: LaravelMaintenanceAction;
  exitCode: number;
  output: string;
}

export type BrokerAction =
  | 'ping'
  | 'get_telemetry'
  | 'list_hestia_users'
  | 'list_domains'
  | 'provision_domain'
  | 'enable_ssl'
  | 'check_dns'
  | 'execute_deploy'
  | 'rollback_release'
  | 'restart_app'
  | 'get_app_logs'
  | 'run_laravel_action';

export interface BrokerRequest<T = unknown> {
  id: string;
  action: BrokerAction;
  payload: T;
}

export interface BrokerResponse<T = unknown> {
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}
