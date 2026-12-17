import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Terminal,
  Trash2,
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
  deployments: DeploymentRow[];
  members: Array<{
    userId: string;
    canDeploy: boolean;
    canEditEnv: boolean;
    user: { id: string; name: string; email: string; role: string };
  }>;
}

interface ProjectDetailPageProps {
  projectId: string;
  user: SessionUser;
  onBack: () => void;
}

type DetailTab = 'overview' | 'config' | 'env' | 'releases' | 'runtime';

export const ProjectDetailPage: React.FC<ProjectDetailPageProps> = ({
  projectId,
  user,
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
  const [copiedKey, setCopiedKey] = useState(false);

  // Config form fields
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

  // Env bulk editor
  const [bulkEnvText, setBulkEnvText] = useState('');

  const canWrite = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const load = useCallback(async () => {
    try {
      const p = await apiFetch<ProjectDetail>(`/projects/${projectId}`);
      setProject(p);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project');
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      const ghMatch = repoUrl.match(/github\.com[:/]([^/]+\/[^/.]+)/i);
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
      setNotice('Project configuration saved.');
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
      setNotice('Generated new ED25519 SSH Deploy Key. Add the public key to your Git repository.');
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
      setNotice("Let's Encrypt SSL enabled cleanly via HestiaCP.");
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
      setNotice('Application process restarted via systemd.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restart failed');
    }
  };

  if (!project) {
    return <div className="py-16 text-center text-sm text-slate-400">Loading project...</div>;
  }

  const webhookUrl = `${window.location.origin}/api/webhooks/project/${project.id}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Domains & Projects
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-white">{project.domain}</h1>
            <StatusBadge status={project.status} />
            <StackBadge stack={project.stackType} />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Hestia user: <span className="font-mono text-slate-300">{project.hestiaUser}</span> ·
            Runtime: <span className="font-mono text-slate-300">{project.runtimeKind}</span>
            {project.assignedPort ? (
              <>
                {' '}
                · Internal Port:{' '}
                <span className="font-mono text-sky-400">127.0.0.1:{project.assignedPort}</span>
              </>
            ) : null}
            {project.activeReleaseId ? (
              <>
                {' '}
                · Active Release:{' '}
                <span className="font-mono text-emerald-400">{project.activeReleaseId}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {project.runtimeKind === 'node' && project.assignedPort && (
            <button
              onClick={handleRestartApp}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Restart App
            </button>
          )}
          <button
            onClick={handleDeployNow}
            disabled={deploying || !project.repoUrl}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {deploying ? 'Queueing...' : 'Deploy Now'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-800 pb-2 text-xs">
        {(
          [
            ['overview', 'Overview & SSL / Webhooks'],
            ['config', 'Git & Build Pipeline'],
            ['env', `Environment (${project.envVariables.length})`],
            ['releases', `Releases & Rollback (${project.deployments.length})`],
            ['runtime', 'Runtime Logs'],
          ] as Array<[DetailTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setTab(id);
              if (id === 'runtime') void handleLoadRuntimeLogs();
            }}
            className={`rounded-lg px-3.5 py-2 font-medium transition ${
              tab === id
                ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
                : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Overview */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0c1222] p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Globe className="h-4 w-4 text-sky-400" /> Domain, DNS & Auto-SSL
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium ${
                  project.sslEnabled
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                <Lock className="h-3 w-3" />
                {project.sslEnabled ? 'SSL Active (HTTPS)' : 'SSL Not Enabled'}
              </span>
              <button
                onClick={handleCheckDns}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Check DNS
              </button>
              {canWrite && !project.sslEnabled && (
                <button
                  onClick={handleEnableSsl}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Issue Let's Encrypt SSL
                </button>
              )}
            </div>
            {dnsResult && (
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs">
                <div>
                  Resolved A Records:{' '}
                  <span className="font-mono text-white">
                    {dnsResult.resolvedIpv4.join(', ') || 'None'}
                  </span>
                </div>
                <div className="mt-1">
                  Status:{' '}
                  <span
                    className={dnsResult.pointsToServer ? 'text-emerald-400' : 'text-amber-300'}
                  >
                    {dnsResult.pointsToServer
                      ? 'Points directly to this VPS'
                      : 'Does not match local VPS IP (or behind Cloudflare proxy)'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0c1222] p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="h-4 w-4 text-sky-400" /> Auto-Deploy Webhook & SSH Deploy Key
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 text-slate-400">Per-Project Webhook URL (GitHub/GitLab)</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-[11px] text-sky-300">
                    {webhookUrl}
                  </code>
                  {canWrite && (
                    <button
                      onClick={handleRotateWebhook}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                    >
                      Rotate Secret
                    </button>
                  )}
                </div>
                {newWebhookSecret && (
                  <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 font-mono text-[11px] text-amber-200">
                    Webhook Secret (copy now): {newWebhookSecret}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-slate-400">
                  <span>SSH Deploy Public Key (ED25519)</span>
                  {canWrite && (
                    <button onClick={handleGenerateSsh} className="text-sky-400 hover:text-sky-300">
                      {project.sshPublicKey ? 'Rotate Key' : 'Generate Key'}
                    </button>
                  )}
                </div>
                {project.sshPublicKey ? (
                  <div className="flex items-start gap-2">
                    <code className="flex-1 break-all rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[10px] text-slate-300">
                      {project.sshPublicKey}
                    </code>
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(project.sshPublicKey!);
                        setCopiedKey(true);
                        setTimeout(() => setCopiedKey(false), 1500);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
                    >
                      {copiedKey ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="text-slate-500">
                    No SSH key generated yet. Click "Generate Key" to connect private repos without
                    a GitHub App.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Git & Build Pipeline */}
      {tab === 'config' && (
        <form
          onSubmit={handleSaveConfig}
          className="space-y-4 rounded-xl border border-slate-800 bg-[#0c1222] p-6 text-xs"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Repository URL</label>
              <input
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                disabled={!canWrite}
                placeholder="https://github.com/org/repo.git"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-slate-300">Branch</label>
                <input
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  disabled={!canWrite}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-300">Root Directory</label>
                <input
                  value={rootDirectory}
                  onChange={(e) => setRootDirectory(e.target.value)}
                  disabled={!canWrite}
                  placeholder="(repo root)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-300">Install Command</label>
              <input
                value={installCommand}
                onChange={(e) => setInstallCommand(e.target.value)}
                disabled={!canWrite}
                placeholder="npm ci --no-audit --no-fund"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">Build Command</label>
              <input
                value={buildCommand}
                onChange={(e) => setBuildCommand(e.target.value)}
                disabled={!canWrite}
                placeholder="npm run build"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-300">
                Start Command (Node / NestJS / Next SSR)
              </label>
              <input
                value={startCommand}
                onChange={(e) => setStartCommand(e.target.value)}
                disabled={!canWrite}
                placeholder="node dist/main.js"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium text-slate-300">Output Directory</label>
                <input
                  value={outputDirectory}
                  onChange={(e) => setOutputDirectory(e.target.value)}
                  disabled={!canWrite}
                  placeholder="dist / public"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-300">Health Check Path</label>
                <input
                  value={healthCheckPath}
                  onChange={(e) => setHealthCheckPath(e.target.value)}
                  disabled={!canWrite}
                  placeholder="/health"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1 text-slate-300">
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
            <div className="pt-2">
              <button
                type="submit"
                className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400"
              >
                Save Pipeline Configuration
              </button>
            </div>
          )}
        </form>
      )}

      {/* TAB 3: Encrypted Environment Variables */}
      {tab === 'env' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <Shield className="h-4 w-4 text-emerald-400" /> Stored Variables (AES-256-GCM)
            </h3>
            {project.envVariables.length === 0 ? (
              <p className="text-xs text-slate-500">No environment variables configured yet.</p>
            ) : (
              <div className="divide-y divide-slate-800/80 text-xs">
                {project.envVariables.map((v) => (
                  <div key={v.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-mono font-semibold text-slate-200">{v.key}</div>
                      <div className="text-[11px] text-slate-500">
                        Encrypted · updated {formatRelativeTime(v.updatedAt)}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteEnv(v.key)}
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSaveEnv}
            className="space-y-3 rounded-xl border border-slate-800 bg-[#0c1222] p-5 text-xs"
          >
            <h3 className="text-sm font-semibold text-white">Add / Update .env Variables</h3>
            <p className="text-slate-400">
              Paste standard <code className="font-mono">KEY=VALUE</code> lines. Values are
              encrypted immediately and masked in all build logs.
            </p>
            <textarea
              rows={8}
              value={bulkEnvText}
              onChange={(e) => setBulkEnvText(e.target.value)}
              placeholder={'DATABASE_URL=postgresql://...\nJWT_SECRET=...\nAPP_ENV=production'}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400"
            >
              Encrypt & Save Variables
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: Releases & 1-Click Rollback */}
      {tab === 'releases' && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0c1222]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <th className="px-4 py-3">Release ID</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Trigger / Commit</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {project.deployments.map((dep) => {
                const isLive = dep.releaseId === project.activeReleaseId;
                return (
                  <tr key={dep.id} className="hover:bg-slate-900/50">
                    <td className="px-4 py-3 font-mono text-slate-200">
                      {dep.releaseId}
                      {isLive && (
                        <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          LIVE
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={dep.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      <span className="lowercase text-slate-400">{dep.trigger}</span> ·{' '}
                      <span className="font-mono">
                        {dep.commitSha ? dep.commitSha.slice(0, 8) : dep.branch}
                      </span>
                      {dep.commitMessage && (
                        <div className="max-w-xs truncate text-[11px] text-slate-500">
                          {dep.commitMessage}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-400">{formatDuration(dep.executionMs)}</td>
                    <td className="px-4 py-3 text-slate-400">
                      {formatRelativeTime(dep.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => setActiveLog({ id: dep.id, status: dep.status })}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          <Terminal className="h-3 w-3 text-sky-400" /> Logs
                        </button>
                        {dep.status === 'SUCCESS' && !isLive && (
                          <button
                            onClick={() => handleRollback(dep.id)}
                            className="inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/25"
                          >
                            <RotateCcw className="h-3 w-3" /> Rollback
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

      {/* TAB 5: Runtime Process Logs */}
      {tab === 'runtime' && (
        <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0c1222] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Systemd Service Output (journald)</h3>
            <button
              onClick={handleLoadRuntimeLogs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
          <pre className="max-h-96 overflow-auto rounded-lg bg-[#070a12] p-4 font-mono text-xs text-slate-300">
            {runtimeLogs || 'Loading runtime logs...'}
          </pre>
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
