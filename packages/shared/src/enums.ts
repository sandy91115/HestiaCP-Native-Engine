export const STACK_TYPES = [
  'STATIC_HTML',
  'REACT_VITE',
  'NEXT_STATIC',
  'NEXT_SSR',
  'NODE_APP',
  'NESTJS',
  'PHP',
  'LARAVEL',
  'CUSTOM',
] as const;

export type StackType = (typeof STACK_TYPES)[number];

export const RUNTIME_KINDS = ['static', 'php', 'node'] as const;
export type RuntimeKind = (typeof RUNTIME_KINDS)[number];

export const PACKAGE_MANAGERS = ['pnpm', 'npm', 'yarn', 'composer', 'none'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export const GIT_AUTH_MODES = [
  'GITHUB_APP',
  'SSH_DEPLOY_KEY',
  'HTTPS_PUBLIC',
  'HTTPS_TOKEN',
] as const;
export type GitAuthMode = (typeof GIT_AUTH_MODES)[number];

export const DEPLOYMENT_STATUSES = [
  'QUEUED',
  'RUNNING',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
  'ROLLED_BACK',
] as const;
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

export const DEPLOYMENT_STAGES = [
  'PREFLIGHT',
  'CLONING',
  'DETECTING',
  'INSTALLING',
  'BUILDING',
  'PREPARING_RELEASE',
  'STARTING_APP',
  'HEALTH_CHECK',
  'SWITCHING_TRAFFIC',
  'CLEANUP',
  'ROLLBACK',
] as const;
export type DeploymentStage = (typeof DEPLOYMENT_STAGES)[number];

export const DEPLOYMENT_TRIGGERS = ['WEBHOOK', 'MANUAL', 'ROLLBACK', 'INITIAL'] as const;
export type DeploymentTrigger = (typeof DEPLOYMENT_TRIGGERS)[number];

export const USER_ROLES = ['ADMIN', 'OPERATOR', 'DEVELOPER', 'VIEWER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PROJECT_STATUSES = ['READY', 'DEPLOYING', 'ACTIVE', 'FAILED', 'SUSPENDED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const SERVER_STATUSES = ['ONLINE', 'DEGRADED', 'OFFLINE', 'SYNCING'] as const;
export type ServerStatus = (typeof SERVER_STATUSES)[number];

export const HESTIA_TEMPLATES = [
  'deploymgr-static',
  'deploymgr-spa',
  'deploymgr-php',
  'deploymgr-laravel',
  'deploymgr-proxy',
] as const;
export type HestiaTemplate = (typeof HESTIA_TEMPLATES)[number];
