import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Database,
  GitBranch,
  Globe,
  History,
  KeyRound,
  Link2,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import { StackBadge, StatusBadge } from '../components/Badges';
import { LiveLogModal } from '../components/LiveLogModal';
import {
  apiFetch,
  formatDuration,
  formatRelativeTime,
  type DeploymentRow,
  type SessionUser,
} from '../lib/api';

interface ProjectDetail {
  id: string;
  serverId: string;
  name: string;
  domain: string;
  hestiaUser: string;
  sslEnabled: boolean;
  status: string;
  stackType: string;
  runtimeKind: string;
  hestiaTemplate: string;
  phpVersion: string | null;
  rootDirectory: string;
  installCommand: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  outputDirectory: string | null;
  runLaravelMigrations: boolean;
  gitAuthMode: string;
  repoUrl: string | null;
  githubRepoFullName: string | null;
  branch: string;
  autoDeploy: boolean;
  sshPublicKey: string | null;
  assignedPort: number | null;
  healthCheckPath: string;
  healthCheckTimeout: number;
  activeReleaseId: string | null;
  lastDeployedAt: string | null;
  lastError: string | null;
  envVariables: Array<{ id: string; key: string; isSecret: boolean; updatedAt: string }>;
  members?: Array<{
    userId: string;
    canDeploy: boolean;
    canEditEnv: boolean;
    user: { id: string; name: string; email: string; role: string };
  }>;
  deployments: DeploymentRow[];
}

interface DirectoryUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER';
  isActive: boolean;
}

interface ProjectDetailPageProps {
  projectId: string;
  user: SessionUser;
  onDomainLoaded?: (domain: string) => void;
  onBack: () => void;
}

type DetailTab = 'overview' | 'config' | 'env' | 'releases' | 'runtime' | 'access';

export const ProjectDetailPage: React.FC<ProjectDetailPageProps> = ({
  projectId,
  user,
  onDomainLoaded,
  onBack,
}) => {
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [activeLog, setActiveLog] = useState<{ id: string; status: string } | null>(null);
  const [dnsResult, setDnsResult] = useState<{
    resolvedIpv4: string[];
    pointsToServer: boolean;
  } | null>(null);
  const [runtimeLogs, setRuntimeLogs] = useState<string>('');
  const [newWebhookSecret, setNewWebhookSecret] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'ssh' | 'webhook' | null>(null);
  const [runningArtisan, setRunningArtisan] = useState<string | null>(null);
  const [artisanResult, setArtisanResult] = useState<{
    action: string;
    exitCode: number;
    output: string;
  } | null>(null);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [accessMap, setAccessMap] = useState<
    Record<string, { canDeploy: boolean; canEditEnv: boolean }>
  >({});
  const [savingAccess, setSavingAccess] = useState(false);

  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [rootDirectory, setRootDirectory] = useState('');
  const [installCommand, setInstallCommand] = useState('');
  const [buildCommand, setBuildCommand] = useState('');
  const [startCommand, setStartCommand] = useState('');
  const [outputDirectory, setOutputDirectory] = useState('');
  const [healthCheckPath, setHealthCheckPath] = useState('/');
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [runLaravelMigrations, setRunLaravelMigrations] = useState(false);
  const [bulkEnvText, setBulkEnvText] = useState('');

  const canWrite = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const load = useCallback(async () => {
    try {
      const p = await apiFetch<ProjectDetail>(`/projects/${projectId}`);
      setProject(p);
      onDomainLoaded?.(p.domain);
      setRepoUrl(p.repoUrl ?? '');
      setBranch(p.branch);
      setRootDirectory(p.rootDirectory);
      setInstallCommand(p.installCommand ?? '');
      setBuildCommand(p.buildCommand ?? '');
      setStartCommand(p.startCommand ?? '');
      setOutputDirectory(p.outputDirectory ?? '');
      setHealthCheckPath(p.healthCheckPath);
      setAutoDeploy(p.autoDeploy);
      setRunLaravelMigrations(p.runLaravelMigrations);
      const nextAccess: Record<string, { canDeploy: boolean; canEditEnv: boolean }> = {};
      for (const m of p.members ?? []) {
        nextAccess[m.userId] = { canDeploy: m.canDeploy, canEditEnv: m.canEditEnv };
      }
      setAccessMap(nextAccess);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project');
    }
  }, [projectId, onDomainLoaded]);

  useEffect(() => {
    void load();
  }, [load]);

  const copyText = (text: string, field: 'ssh' | 'webhook') => {
    void navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const handleDeployNow = async () => {
    setDeploying(true);
    setError(null);
    try {
      const dep = await apiFetch<DeploymentRow>(`/projects/${projectId}/deploy`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setActiveLog({ id: dep.id, status: dep.status });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deploy failed to queue');
    } finally {
      setDeploying(false);
    }
  };

  const handleRollback = async (targetDeploymentId: string) => {
    setError(null);
    try {
      const dep = await apiFetch<DeploymentRow>(`/projects/${projectId}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ targetDeploymentId }),
      });
      setActiveLog({ id: dep.id, status: dep.status });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const ghMatch = repoUrl.trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i);
      await apiFetch(`/projects/${projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          repoUrl: repoUrl.trim() || null,
          githubRepoFullName: ghMatch?.[1] ?? null,
          branch: branch.trim(),
          rootDirectory: rootDirectory.trim(),
          installCommand: installCommand.trim() || null,
          buildCommand: buildCommand.trim() || null,
          startCommand: startCommand.trim() || null,
          outputDirectory: outputDirectory.trim() || null,
          healthCheckPath: healthCheckPath.trim() || '/',
          autoDeploy,
          runLaravelMigrations,
        }),
      });
      setNotice('Pipeline configuration saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }
  };

  const handleSaveEnv = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const variables: Array<{ key: string; value: string }> = [];
    for (const rawLine of bulkEnvText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      variables.push({ key, value });
    }
    if (variables.length === 0) {
      setError('Enter at least one KEY=VALUE line.');
      return;
    }
    try {
      await apiFetch(`/projects/${projectId}/env`, {
        method: 'PUT',
        body: JSON.stringify({ variables }),
      });
      setBulkEnvText('');
      setNotice(`Encrypted and saved ${variables.length} environment variable(s).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save environment variables');
    }
  };

  const handleDeleteEnv = async (key: string) => {
    try {
      await apiFetch(`/projects/${projectId}/env/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete env variable');
    }
  };

  const handleGenerateSsh = async () => {
    try {
      await apiFetch(`/projects/${projectId}/ssh-key`, { method: 'POST' });
      setNotice('Generated new ED25519 SSH Deploy Key.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate SSH key');
    }
  };

  const handleRotateWebhook = async () => {
    try {
      const res = await apiFetch<{ webhookSecret: string }>(
        `/projects/${projectId}/webhook-secret`,
        { method: 'POST' },
      );
      setNewWebhookSecret(res.webhookSecret);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate webhook secret');
    }
  };

  const handleCheckDns = async () => {
    try {
      setDnsResult(
        await apiFetch<{ resolvedIpv4: string[]; pointsToServer: boolean }>(
          `/projects/${projectId}/dns`,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DNS lookup failed');
    }
  };

  const handleEnableSsl = async () => {
    try {
      await apiFetch(`/projects/${projectId}/ssl`, { method: 'POST' });
      setNotice("Let's Encrypt SSL enabled via HestiaCP.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SSL issuance failed');
    }
  };

  const handleLoadRuntimeLogs = async () => {
    try {
      const res = await apiFetch<{ logs: string }>(`/projects/${projectId}/runtime-logs`);
      setRuntimeLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load runtime logs');
    }
  };

  const handleRestartApp = async () => {
    try {
      await apiFetch(`/projects/${projectId}/restart`, { method: 'POST' });
      setNotice('Application service restarted via systemd.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restart failed');
    }
  };

  const handleLoadAccess = async () => {
    if (!canWrite) return;
    try {
      const list = await apiFetch<DirectoryUser[]>('/team/directory');
      setDirectory(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team directory');
    }
  };

  const handleSaveAccess = async () => {
    setError(null);
    setNotice(null);
    setSavingAccess(true);
    try {
      const members = Object.entries(accessMap).map(([userId, perm]) => {
        const u = directory.find((d) => d.id === userId);
        const isViewer = u?.role === 'VIEWER';
        return {
          userId,
          canDeploy: isViewer ? false : perm.canDeploy,
          canEditEnv: isViewer ? false : perm.canEditEnv,
        };
      });
      await apiFetch(`/projects/${projectId}/members`, {
        method: 'PUT',
        body: JSON.stringify({ members }),
      });
      setNotice(`Saved access permissions for ${project?.domain ?? 'domain'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save permissions');
    } finally {
      setSavingAccess(false);
    }
  };

  const handleLaravelAction = async (
    action: 'migrate' | 'cache_clear' | 'seed' | 'storage_link',
  ) => {
    setError(null);
    setNotice(null);
    setRunningArtisan(action);
    try {
      const res = await apiFetch<{ action: string; exitCode: number; output: string }>(
        `/projects/${projectId}/laravel-action`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        },
      );
      setArtisanResult(res);
      if (res.exitCode === 0) {
        setNotice(`Artisan "${action}" completed cleanly.`);
      } else {
        setError(`Artisan "${action}" exited with code ${res.exitCode}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Artisan action failed');
    } finally {
      setRunningArtisan(null);
    }
  };

  if (!project) {
    return (
      <div className="space-y-4">
        <div className="dm-card h-36 animate-pulse" />
        <div className="dm-card h-72 animate-pulse" />
      </div>
    );
  }

  const webhookUrl = `${window.location.origin}/api/webhooks/project/${project.id}`;

  const tabs: Array<{
    id: DetailTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Overview & SSL', icon: Globe },
    { id: 'config', label: 'Git & Pipeline', icon: Settings2 },
    { id: 'env', label: `Environment (${project.envVariables.length})`, icon: Shield },
    { id: 'releases', label: `Releases (${project.deployments.length})`, icon: History },
    { id: 'runtime', label: 'Runtime Logs', icon: Terminal },
    ...(canWrite
      ? [
          {
            id: 'access' as DetailTab,
            label: `Access (${Object.keys(accessMap).length})`,
            icon: Users,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Domains
      </button>

      {/* Hero Summary Card */}
      <section className="dm-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#F4F4F5]">
                {project.domain}
              </h1>
              <StatusBadge status={project.status} />
              <StackBadge stack={project.stackType} />
            </div>
            <p className="text-[13px] text-[#A1A1AA]">
              {project.repoUrl ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px]">
                  <GitBranch className="h-3.5 w-3.5 text-[#71717A]" />
                  {project.githubRepoFullName ?? project.repoUrl} · {project.branch}
                </span>
              ) : (
                'No Git repository linked yet — configure it in Git & Pipeline.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {project.runtimeKind === 'node' && project.assignedPort && (
              <button
                type="button"
                onClick={handleRestartApp}
                className="dm-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-[13px]"
              >
                <RefreshCw className="h-4 w-4" /> Restart App
              </button>
            )}
            <button
              type="button"
              onClick={handleDeployNow}
              disabled={deploying || !project.repoUrl}
              className="dm-btn-primary inline-flex items-center gap-2 px-4 py-2 text-[13px]"
            >
              <Play className="h-4 w-4" />
              {deploying ? 'Queueing...' : 'Deploy Now'}
            </button>
          </div>
        </div>

        {/* 4-column Metadata Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#26262B] pt-5 sm:grid-cols-4">
          <div className="rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5">
            <div className="text-[11px] text-[#71717A]">Hestia User</div>
            <div className="mt-0.5 font-mono text-[13px] font-medium text-[#F4F4F5]">
              {project.hestiaUser}
            </div>
          </div>
          <div className="rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5">
            <div className="text-[11px] text-[#71717A]">Runtime / Port</div>
            <div className="mt-0.5 font-mono text-[13px] font-medium text-[#22D3EE]">
              {project.runtimeKind}
              {project.assignedPort ? ` :${project.assignedPort}` : ''}
            </div>
          </div>
          <div className="rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5">
            <div className="text-[11px] text-[#71717A]">Active Release</div>
            <div className="mt-0.5 truncate font-mono text-[12px] font-medium text-[#22C55E]">
              {project.activeReleaseId ?? 'Not deployed'}
            </div>
          </div>
          <div className="rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5">
            <div className="text-[11px] text-[#71717A]">Auto Deploy</div>
            <div className="mt-0.5 font-mono text-[13px] font-medium text-[#F4F4F5]">
              {project.autoDeploy ? 'Enabled' : 'Manual only'}
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <div className="rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-4 py-3 text-[13px] text-[#4ADE80]">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-[#F87171]/30 bg-[#F87171]/10 px-4 py-3 text-[13px] text-[#F87171]">
          {error}
        </div>
      )}

      {/* Segmented Pill Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#26262B] bg-[#141416] p-1">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                if (item.id === 'runtime') void handleLoadRuntimeLogs();
                if (item.id === 'access') void handleLoadAccess();
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors ${
                active ? 'bg-[#26262B] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Overview */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="dm-card space-y-4 p-6">
            <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-[#F4F4F5]">
              <Globe className="h-4 w-4 text-[#22D3EE]" /> Domain, DNS & Auto-SSL
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ${
                  project.sslEnabled ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEF3C7] text-[#B45309]'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                {project.sslEnabled ? 'HTTPS Active' : 'SSL Pending'}
              </span>
              <button
                type="button"
                onClick={handleCheckDns}
                className="dm-btn-secondary px-3.5 py-1.5 text-[12px]"
              >
                Check DNS
              </button>
              {canWrite && !project.sslEnabled && (
                <button
                  type="button"
                  onClick={handleEnableSsl}
                  className="dm-btn-primary px-3.5 py-1.5 text-[12px]"
                >
                  Issue Let&apos;s Encrypt SSL
                </button>
              )}
            </div>
            {dnsResult && (
              <div className="rounded-xl border border-[#26262B] bg-[#141416] p-3.5 text-[12px]">
                <div className="text-[#A1A1AA]">
                  Resolved A Records:{' '}
                  <span className="font-mono text-[#F4F4F5]">
                    {dnsResult.resolvedIpv4.join(', ') || 'None'}
                  </span>
                </div>
                <div className="mt-1">
                  <span className={dnsResult.pointsToServer ? 'text-[#4ADE80]' : 'text-[#FBBF24]'}>
                    {dnsResult.pointsToServer
                      ? 'Points directly to this VPS'
                      : 'Does not match local VPS IP (or behind proxy)'}
                  </span>
                </div>
              </div>
            )}
          </section>

          <section className="dm-card space-y-4 p-6">
            <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-[#F4F4F5]">
              <KeyRound className="h-4 w-4 text-[#22D3EE]" /> Webhook & SSH Deploy Key
            </h2>
            <div className="space-y-4 text-[13px]">
              <div>
                <div className="mb-1.5 text-[12px] font-medium text-[#A1A1AA]">
                  Per-Project Webhook URL
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-xl border border-[#26262B] bg-[#141416] px-3 py-2 font-mono text-[12px] text-[#22D3EE]">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy webhook URL"
                    onClick={() => copyText(webhookUrl, 'webhook')}
                    className="dm-btn-secondary p-2"
                  >
                    {copiedField === 'webhook' ? (
                      <Check className="h-4 w-4 text-[#22C55E]" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={handleRotateWebhook}
                      className="dm-btn-secondary px-3 py-2 text-[12px]"
                    >
                      Rotate
                    </button>
                  )}
                </div>
                {newWebhookSecret && (
                  <div className="mt-2 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 font-mono text-[12px] text-[#FBBF24]">
                    Secret (copy once): {newWebhookSecret}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#A1A1AA]">
                    SSH Deploy Public Key (ED25519)
                  </span>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={handleGenerateSsh}
                      className="font-medium text-[#22D3EE] hover:underline"
                    >
                      {project.sshPublicKey ? 'Rotate Key' : 'Generate Key'}
                    </button>
                  )}
                </div>
                {project.sshPublicKey ? (
                  <div className="flex items-start gap-2">
                    <code className="flex-1 break-all rounded-xl border border-[#26262B] bg-[#141416] p-3 font-mono text-[11px] text-[#A1A1AA]">
                      {project.sshPublicKey}
                    </code>
                    <button
                      type="button"
                      aria-label="Copy SSH public key"
                      onClick={() => copyText(project.sshPublicKey!, 'ssh')}
                      className="dm-btn-secondary p-2"
                    >
                      {copiedField === 'ssh' ? (
                        <Check className="h-4 w-4 text-[#22C55E]" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="text-[12px] text-[#71717A]">
                    Generate an ED25519 key to connect private Git repositories directly.
                  </p>
                )}
              </div>
            </div>
          </section>

          {project.stackType === 'LARAVEL' && (
            <section className="dm-card space-y-4 p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-[#F4F4F5]">
                    <Terminal className="h-4 w-4 text-[#22D3EE]" /> Laravel Quick Actions (Zero-SSH
                    Artisan)
                  </h2>
                  <p className="mt-1 text-[12px] text-[#71717A]">
                    Runs safely as{' '}
                    <span className="font-mono text-[#A1A1AA]">{project.hestiaUser}</span> inside{' '}
                    <span className="font-mono text-[#A1A1AA]">
                      /home/{project.hestiaUser}/web/{project.domain}/deploymgr/app
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={runningArtisan !== null}
                  onClick={() => handleLaravelAction('migrate')}
                  className="dm-btn-primary inline-flex items-center gap-2 px-3.5 py-2 text-[12.5px]"
                >
                  <Database className="h-3.5 w-3.5" />
                  {runningArtisan === 'migrate' ? 'Running Migrate...' : 'Run Migrate'}
                </button>
                <button
                  type="button"
                  disabled={runningArtisan !== null}
                  onClick={() => handleLaravelAction('cache_clear')}
                  className="dm-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-[12.5px]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${runningArtisan === 'cache_clear' ? 'animate-spin' : ''}`}
                  />
                  {runningArtisan === 'cache_clear' ? 'Clearing Cache...' : 'Clear & Rebuild Cache'}
                </button>
                <button
                  type="button"
                  disabled={runningArtisan !== null}
                  onClick={() => handleLaravelAction('seed')}
                  className="dm-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-[12.5px]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#FBBF24]" />
                  {runningArtisan === 'seed' ? 'Seeding DB...' : 'Run Seeder'}
                </button>
                <button
                  type="button"
                  disabled={runningArtisan !== null}
                  onClick={() => handleLaravelAction('storage_link')}
                  className="dm-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-[12.5px]"
                >
                  <Link2 className="h-3.5 w-3.5 text-[#22D3EE]" />
                  {runningArtisan === 'storage_link' ? 'Linking...' : 'Storage Link'}
                </button>
              </div>

              {artisanResult && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-mono text-[#A1A1AA]">Action: {artisanResult.action}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                        artisanResult.exitCode === 0
                          ? 'bg-[#DCFCE7] text-[#15803D]'
                          : 'bg-[#FEE2E2] text-[#B91C1C]'
                      }`}
                    >
                      exit {artisanResult.exitCode}
                    </span>
                  </div>
                  <pre className="max-h-60 overflow-auto rounded-xl border border-[#26262B] bg-[#141416] p-3.5 font-mono text-[12px] text-[#E4E4E7]">
                    {artisanResult.output}
                  </pre>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Pipeline Config */}
      {tab === 'config' && (
        <form onSubmit={handleSaveConfig} className="dm-card space-y-5 p-6 text-[13px]">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="cfg-repo" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Repository URL
              </label>
              <input
                id="cfg-repo"
                name="repoUrl"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                disabled={!canWrite}
                className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-branch" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Branch
                </label>
                <input
                  id="cfg-branch"
                  name="branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  disabled={!canWrite}
                  className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                />
              </div>
              <div>
                <label htmlFor="cfg-root" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Root Directory
                </label>
                <input
                  id="cfg-root"
                  name="rootDirectory"
                  value={rootDirectory}
                  onChange={(e) => setRootDirectory(e.target.value)}
                  disabled={!canWrite}
                  className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="cfg-install" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Install Command
              </label>
              <input
                id="cfg-install"
                name="installCommand"
                value={installCommand}
                onChange={(e) => setInstallCommand(e.target.value)}
                disabled={!canWrite}
                className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="cfg-build" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Build Command
              </label>
              <input
                id="cfg-build"
                name="buildCommand"
                value={buildCommand}
                onChange={(e) => setBuildCommand(e.target.value)}
                disabled={!canWrite}
                className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="cfg-start" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Start Command (Node / NestJS / Next SSR)
              </label>
              <input
                id="cfg-start"
                name="startCommand"
                value={startCommand}
                onChange={(e) => setStartCommand(e.target.value)}
                disabled={!canWrite}
                className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-out" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Output Directory
                </label>
                <input
                  id="cfg-out"
                  name="outputDirectory"
                  value={outputDirectory}
                  onChange={(e) => setOutputDirectory(e.target.value)}
                  disabled={!canWrite}
                  className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                />
              </div>
              <div>
                <label htmlFor="cfg-health" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Health Check Path
                </label>
                <input
                  id="cfg-health"
                  name="healthCheckPath"
                  value={healthCheckPath}
                  onChange={(e) => setHealthCheckPath(e.target.value)}
                  disabled={!canWrite}
                  className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-[#A1A1AA]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={autoDeploy}
                disabled={!canWrite}
                onChange={(e) => setAutoDeploy(e.target.checked)}
              />
              Auto Deploy on Git Push Webhook
            </label>
            {project.stackType === 'LARAVEL' && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={runLaravelMigrations}
                  disabled={!canWrite}
                  onChange={(e) => setRunLaravelMigrations(e.target.checked)}
                />
                Run <code className="font-mono">php artisan migrate --force</code> on deploy
              </label>
            )}
          </div>

          {canWrite && (
            <div className="border-t border-[#26262B] pt-4">
              <button type="submit" className="dm-btn-primary px-4 py-2 text-[13px]">
                Save Pipeline Configuration
              </button>
            </div>
          )}
        </form>
      )}

      {/* Encrypted Environment Variables */}
      {tab === 'env' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="dm-card p-6">
            <h2 className="mb-4 flex items-center gap-2 font-display text-[17px] font-semibold text-[#F4F4F5]">
              <Shield className="h-4 w-4 text-[#22C55E]" /> Encrypted Variables (AES-256-GCM)
            </h2>
            {project.envVariables.length === 0 ? (
              <p className="text-[13px] text-[#71717A]">No environment variables stored yet.</p>
            ) : (
              <div className="divide-y divide-[#26262B]">
                {project.envVariables.map((v) => (
                  <div key={v.id} className="flex items-center justify-between py-3">
                    <div>
                      <div className="font-mono text-[13px] font-medium text-[#F4F4F5]">
                        {v.key}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                        •••••••• · updated {formatRelativeTime(v.updatedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${v.key}`}
                      onClick={() => handleDeleteEnv(v.key)}
                      className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F87171]/10 hover:text-[#F87171]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <form onSubmit={handleSaveEnv} className="dm-card space-y-3.5 p-6 text-[13px]">
            <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
              Add / Update .env Variables
            </h2>
            <p className="text-[#A1A1AA]">
              Paste standard <code className="font-mono text-[12px]">KEY=VALUE</code> lines. Values
              are encrypted at rest and automatically masked in all build logs.
            </p>
            <textarea
              id="env-bulk-input"
              name="envBulk"
              aria-label="Bulk environment variables"
              rows={8}
              value={bulkEnvText}
              onChange={(e) => setBulkEnvText(e.target.value)}
              placeholder={'DATABASE_URL=postgresql://...\nJWT_SECRET=...\nAPP_ENV=production'}
              className="dm-input w-full p-3.5 font-mono text-[12px]"
            />
            <button type="submit" className="dm-btn-primary px-4 py-2 text-[13px]">
              Encrypt & Save Variables
            </button>
          </form>
        </div>
      )}

      {/* Releases & 1-Click Rollback */}
      {tab === 'releases' && (
        <div className="dm-card overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-b border-[#26262B] bg-[#141416] text-[11px] font-semibold tracking-wider text-[#71717A] uppercase">
                <th className="px-5 py-3.5">Release ID</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Trigger / Commit</th>
                <th className="px-4 py-3.5">Duration</th>
                <th className="px-4 py-3.5">Timestamp</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#26262B] text-[13px]">
              {project.deployments.map((dep) => {
                const isLive = dep.releaseId === project.activeReleaseId;
                return (
                  <tr key={dep.id} className="transition-colors hover:bg-[#1F1F24]">
                    <td className="px-5 py-3.5 font-mono text-[12px] font-medium text-[#F4F4F5]">
                      {dep.releaseId}
                      {isLive && (
                        <span className="ml-2 rounded-full bg-[#DCFCE7] px-2 py-0.5 font-sans text-[10px] font-bold text-[#15803D]">
                          Live
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={dep.status} />
                    </td>
                    <td className="px-4 py-3.5 text-[#A1A1AA]">
                      <span className="capitalize">{dep.trigger.toLowerCase()}</span> ·{' '}
                      <span className="font-mono text-[12px] text-[#F4F4F5]">
                        {dep.commitSha ? dep.commitSha.slice(0, 8) : dep.branch}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[12px] text-[#A1A1AA] tabular-nums">
                      {formatDuration(dep.executionMs)}
                    </td>
                    <td className="px-4 py-3.5 text-[#A1A1AA]">
                      {formatRelativeTime(dep.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveLog({ id: dep.id, status: dep.status })}
                          className="dm-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px]"
                        >
                          <Terminal className="h-3.5 w-3.5 text-[#22D3EE]" /> Logs
                        </button>
                        {dep.status === 'SUCCESS' && !isLive && (
                          <button
                            type="button"
                            onClick={() => handleRollback(dep.id)}
                            className="dm-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Rollback
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Runtime Logs */}
      {tab === 'runtime' && (
        <div className="dm-card space-y-3 p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
              {project.runtimeKind === 'node'
                ? 'Runtime Service Output (journald)'
                : 'Domain Runtime & Error Logs (Apache / Nginx / Laravel)'}
            </h2>
            <button
              type="button"
              onClick={handleLoadRuntimeLogs}
              className="dm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
          <pre className="max-h-96 overflow-auto rounded-xl border border-[#26262B] bg-[#141416] p-4 font-mono text-[12px] text-[#A1A1AA]">
            {runtimeLogs || 'Loading runtime logs...'}
          </pre>
        </div>
      )}

      {/* Team Access & Permissions */}
      {tab === 'access' && canWrite && (
        <div className="dm-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-[#F4F4F5]">
                <Users className="h-4 w-4 text-[#22D3EE]" /> Domain Access & Permissions
              </h2>
              <p className="mt-1 text-[12.5px] text-[#A1A1AA]">
                ADMIN and OPERATOR accounts always have full access. Assign DEVELOPER or VIEWER
                members below and toggle their permissions for{' '}
                <span className="font-mono text-[#F4F4F5]">{project.domain}</span>.
              </p>
            </div>
            <button
              type="button"
              disabled={savingAccess}
              onClick={handleSaveAccess}
              className="dm-btn-primary px-4 py-2 text-[13px]"
            >
              {savingAccess ? 'Saving...' : 'Save Permissions'}
            </button>
          </div>

          <div className="divide-y divide-[#26262B] overflow-hidden rounded-xl border border-[#26262B] bg-[#141416]">
            {directory.filter((u) => u.role === 'DEVELOPER' || u.role === 'VIEWER').length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-[#71717A]">
                No Developer or Viewer accounts found. Create team members under Settings → Team &
                RBAC.
              </div>
            ) : (
              directory
                .filter((u) => u.role === 'DEVELOPER' || u.role === 'VIEWER')
                .map((u) => {
                  const perm = accessMap[u.id];
                  const assigned = Boolean(perm);
                  return (
                    <div
                      key={u.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px] ${
                        u.isActive ? '' : 'opacity-50'
                      }`}
                    >
                      <label className="flex min-w-0 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={assigned}
                          onChange={() =>
                            setAccessMap((prev) => {
                              const next = { ...prev };
                              if (next[u.id]) delete next[u.id];
                              else
                                next[u.id] = { canDeploy: u.role !== 'VIEWER', canEditEnv: false };
                              return next;
                            })
                          }
                          className="h-4 w-4 rounded accent-[#2563EB]"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#F4F4F5]">{u.name}</span>
                            <span className="rounded bg-[#222226] px-1.5 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                              {u.role}
                            </span>
                            {!u.isActive && (
                              <span className="rounded bg-[#FEE2E2] px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                                Inactive
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11.5px] text-[#71717A]">{u.email}</div>
                        </div>
                      </label>

                      {assigned && u.role === 'DEVELOPER' && (
                        <div className="flex items-center gap-4 text-[12px]">
                          <label className="flex cursor-pointer items-center gap-1.5 text-[#A1A1AA]">
                            <input
                              type="checkbox"
                              checked={perm.canDeploy}
                              onChange={(e) =>
                                setAccessMap((prev) => ({
                                  ...prev,
                                  [u.id]: { ...prev[u.id]!, canDeploy: e.target.checked },
                                }))
                              }
                              className="h-3.5 w-3.5 rounded accent-[#22C55E]"
                            />
                            Can Deploy
                          </label>
                          <label className="flex cursor-pointer items-center gap-1.5 text-[#A1A1AA]">
                            <input
                              type="checkbox"
                              checked={perm.canEditEnv}
                              onChange={(e) =>
                                setAccessMap((prev) => ({
                                  ...prev,
                                  [u.id]: { ...prev[u.id]!, canEditEnv: e.target.checked },
                                }))
                              }
                              className="h-3.5 w-3.5 rounded accent-[#F59E0B]"
                            />
                            Can Edit .env
                          </label>
                        </div>
                      )}
                      {assigned && u.role === 'VIEWER' && (
                        <span className="text-[12px] text-[#71717A]">Read-only access</span>
                      )}
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {activeLog && (
        <LiveLogModal
          deploymentId={activeLog.id}
          domain={project.domain}
          initialStatus={activeLog.status}
          onClose={() => {
            setActiveLog(null);
            void load();
          }}
        />
      )}
    </div>
  );
};
