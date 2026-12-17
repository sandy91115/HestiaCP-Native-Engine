import React, { useCallback, useEffect, useState } from 'react';
import { Globe, Lock, Plus, Search, X } from 'lucide-react';
import { StackBadge, StatusBadge } from '../components/Badges';
import {
  apiFetch,
  formatRelativeTime,
  type ProjectRow,
  type ServerRow,
  type SessionUser,
} from '../lib/api';

interface ProjectsPageProps {
  user: SessionUser;
  onOpenProject: (projectId: string) => void;
}

const STACK_OPTIONS = [
  { value: 'STATIC_HTML', label: 'HTML / CSS / JS (Static)' },
  { value: 'REACT_VITE', label: 'React / Vite / SPA' },
  { value: 'NEXT_STATIC', label: 'Next.js (Static Export)' },
  { value: 'NEXT_SSR', label: 'Next.js (SSR Server)' },
  { value: 'NESTJS', label: 'NestJS (TypeScript API)' },
  { value: 'NODE_APP', label: 'Node.js / Express / TS' },
  { value: 'LARAVEL', label: 'Laravel (PHP)' },
  { value: 'PHP', label: 'PHP / WordPress' },
  { value: 'CUSTOM', label: 'Custom Commands' },
];

export const ProjectsPage: React.FC<ProjectsPageProps> = ({ user, onOpenProject }) => {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [search, setSearch] = useState('');
  const [stackFilter, setStackFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [hestiaUser, setHestiaUser] = useState('admin');
  const [serverId, setServerId] = useState('');
  const [stackType, setStackType] = useState('NESTJS');
  const [gitAuthMode, setGitAuthMode] = useState<'GITHUB_APP' | 'SSH_DEPLOY_KEY' | 'HTTPS_PUBLIC'>(
    'SSH_DEPLOY_KEY',
  );
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [rootDirectory, setRootDirectory] = useState('');
  const [provisionInHestia, setProvisionInHestia] = useState(true);
  const [enableSsl, setEnableSsl] = useState(true);
  const [autoDeploy, setAutoDeploy] = useState(true);
  const [creating, setCreating] = useState(false);

  const canCreate = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (stackFilter) qs.set('stack', stackFilter);
      const [projList, srvList] = await Promise.all([
        apiFetch<ProjectRow[]>(`/projects?${qs.toString()}`),
        apiFetch<ServerRow[]>('/servers'),
      ]);
      setProjects(projList);
      setServers(srvList);
      if (!serverId && srvList[0]) {
        setServerId(srvList[0].id);
        if (srvList[0].hestiaUsers?.[0]) setHestiaUser(srvList[0].hestiaUsers[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    }
  }, [search, stackFilter, serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const githubFullNameMatch = repoUrl.match(/github\.com[:/]([^/]+\/[^/.]+)/i);
      const res = await apiFetch<{ project: ProjectRow }>('/projects', {
        method: 'POST',
        body: JSON.stringify({
          serverId,
          name: name.trim() || domain.trim(),
          domain: domain.trim().toLowerCase(),
          hestiaUser: hestiaUser.trim(),
          provisionInHestia,
          enableSsl,
          stackType,
          gitAuthMode,
          repoUrl: repoUrl.trim() || null,
          githubRepoFullName: githubFullNameMatch?.[1] ?? null,
          branch: branch.trim() || 'main',
          rootDirectory: rootDirectory.trim(),
          autoDeploy,
        }),
      });
      setShowCreate(false);
      onOpenProject(res.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-sky-400 uppercase">
            Websites & Repositories
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">Domains & Projects</h1>
          <p className="mt-1 text-sm text-slate-400">
            Connect domains to GitHub repos across HTML/JS, React, Next.js, Node, NestJS, PHP &
            Laravel.
          </p>
        </div>

        {canCreate && (
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
          >
            <Plus className="h-4 w-4" />
            New Project / Domain
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search domain, project name, or GitHub repo..."
            className="w-full rounded-lg border border-slate-800 bg-[#0c1222] py-2 pr-3 pl-9 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <select
          value={stackFilter}
          onChange={(e) => setStackFilter(e.target.value)}
          className="rounded-lg border border-slate-800 bg-[#0c1222] px-3 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
        >
          <option value="">All Tech Stacks</option>
          {STACK_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Projects Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0c1222]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              <th className="px-4 py-3">Domain</th>
              <th className="px-4 py-3">Stack</th>
              <th className="px-4 py-3">Repository / Branch</th>
              <th className="px-4 py-3">Auto Deploy</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Deployed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {projects.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                  No domains found. Sync your HestiaCP server or click "New Project / Domain".
                </td>
              </tr>
            ) : (
              projects.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onOpenProject(p.id)}
                  className="cursor-pointer hover:bg-slate-900/60"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      {p.sslEnabled ? (
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Globe className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      <div>
                        <div className="font-semibold text-sky-400">{p.domain}</div>
                        <div className="text-[11px] text-slate-500">
                          user: {p.hestiaUser}
                          {p.assignedPort ? ` · port :${p.assignedPort}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <StackBadge stack={p.stackType} />
                  </td>
                  <td className="px-4 py-3.5 font-mono text-slate-300">
                    {p.githubRepoFullName || p.repoUrl ? (
                      <div>
                        <div className="max-w-xs truncate">{p.githubRepoFullName ?? p.repoUrl}</div>
                        <div className="text-[11px] text-slate-500">branch: {p.branch}</div>
                      </div>
                    ) : (
                      <span className="text-slate-500">Not connected</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${
                        p.autoDeploy
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.autoDeploy ? 'ON' : 'OFF'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-4 py-3.5 text-slate-400">
                    {formatRelativeTime(p.lastDeployedAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create Project / Domain Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0c1222] p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">New Project / Connect Domain</h2>
                <p className="text-xs text-slate-400">
                  Provisions HestiaCP domain (optional) and sets up zero-downtime deployment.
                </p>
              </div>
              <button
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Domain Name *</label>
                  <input
                    required
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="api.client.com"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Project Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Client Checkout API"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Target Server</label>
                  <select
                    value={serverId}
                    onChange={(e) => setServerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    {servers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.hostname})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-300">HestiaCP User *</label>
                  <input
                    required
                    value={hestiaUser}
                    onChange={(e) => setHestiaUser(e.target.value)}
                    placeholder="admin"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Tech Stack *</label>
                  <select
                    value={stackType}
                    onChange={(e) => setStackType(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    {STACK_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Git Auth Mode</label>
                  <select
                    value={gitAuthMode}
                    onChange={(e) =>
                      setGitAuthMode(
                        e.target.value as 'GITHUB_APP' | 'SSH_DEPLOY_KEY' | 'HTTPS_PUBLIC',
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                  >
                    <option value="GITHUB_APP">GitHub App (Organization)</option>
                    <option value="SSH_DEPLOY_KEY">SSH Deploy Key (Any Private Repo)</option>
                    <option value="HTTPS_PUBLIC">Public HTTPS Git Repo</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-300">Git Repository URL</label>
                <input
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/your-org/project.git or git@github.com:org/repo.git"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-300">Branch</label>
                  <input
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-300">
                    Monorepo Subdirectory (optional)
                  </label>
                  <input
                    value={rootDirectory}
                    onChange={(e) => setRootDirectory(e.target.value)}
                    placeholder="e.g. apps/api"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-slate-300">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={provisionInHestia}
                    onChange={(e) => setProvisionInHestia(e.target.checked)}
                  />
                  Create domain in HestiaCP
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enableSsl}
                    onChange={(e) => setEnableSsl(e.target.checked)}
                  />
                  Issue Let's Encrypt SSL
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoDeploy}
                    onChange={(e) => setAutoDeploy(e.target.checked)}
                  />
                  Enable Auto-Deploy
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
