let csrfToken = '';

export function setCsrfToken(token: string) {
  csrfToken = token;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) message = errBody.message.join(', ');
      else if (errBody.message) message = errBody.message;
    } catch {
      // keep default
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER';
}

export interface SessionResponse {
  authenticated: boolean;
  needsSetup: boolean;
  csrfToken?: string;
  user?: SessionUser;
}

export interface DeploymentRow {
  id: string;
  projectId: string;
  releaseId: string;
  trigger: string;
  status: string;
  currentStage: string;
  branch: string;
  commitSha: string | null;
  commitMessage: string | null;
  commitAuthor: string | null;
  activePort: number | null;
  queueWaitMs: number | null;
  executionMs: number | null;
  errorSummary: string | null;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  project?: { id: string; domain: string; name: string; stackType: string };
  triggeredBy?: { id: string; name: string; email: string } | null;
}

export interface ServerRow {
  id: string;
  slug: string;
  name: string;
  hostname: string;
  status: string;
  hestiaVersion: string | null;
  osName: string | null;
  hestiaUsers?: string[];
  lastSyncedAt: string | null;
  brokerMode?: string;
  _count?: { projects: number };
  telemetryJson?: {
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
    services: Record<string, string>;
  } | null;
}

export interface ProjectRow {
  id: string;
  serverId: string;
  name: string;
  domain: string;
  hestiaUser: string;
  sslEnabled: boolean;
  status: string;
  stackType: string;
  runtimeKind: string;
  branch: string;
  repoUrl: string | null;
  githubRepoFullName: string | null;
  autoDeploy: boolean;
  assignedPort: number | null;
  activeReleaseId: string | null;
  lastDeployedAt: string | null;
  lastError: string | null;
  server?: { id: string; name: string; hostname: string };
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
