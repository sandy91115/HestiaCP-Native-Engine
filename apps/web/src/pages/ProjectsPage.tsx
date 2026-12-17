import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  GitBranch,
  Globe,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  X,
  Zap,
} from 'lucide-react';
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
  initialSearch?: string;
  openCreateNonce?: number;
  onOpenProject: (projectId: string, domain?: string) => void;
}

const STACK_OPTIONS = [
  { value: 'STATIC_HTML', label: 'HTML / CSS / JS' },
  { value: 'REACT_VITE', label: 'React / Vite' },
  { value: 'NEXT_STATIC', label: 'Next Static' },
  { value: 'NEXT_SSR', label: 'Next.js SSR' },
  { value: 'NESTJS', label: 'NestJS' },
  { value: 'NODE_APP', label: 'Node.js / TS' },
  { value: 'LARAVEL', label: 'Laravel' },
  { value: 'PHP', label: 'PHP / WP' },
  { value: 'CUSTOM', label: 'Custom' },
];

function getStackAvatar(stack: string): { code: string; cls: string } {
  const map: Record<string, { code: string; cls: string }> = {
    NESTJS: { code: 'NJ', cls: 'bg-[#2A1B1D] text-[#F87171]' },
    NODE_APP: { code: 'JS', cls: 'bg-[#172B23] text-[#4ADE80]' },
    NEXT_SSR: { code: 'NX', cls: 'bg-[#192638] text-[#38BDF8]' },
    NEXT_STATIC: { code: 'NX', cls: 'bg-[#192638] text-[#38BDF8]' },
    REACT_VITE: { code: 'RV', cls: 'bg-[#162730] text-[#22D3EE]' },
    LARAVEL: { code: 'LV', cls: 'bg-[#2C2017] text-[#FB923C]' },
    PHP: { code: 'PH', cls: 'bg-[#231F33] text-[#C084FC]' },
    STATIC_HTML: { code: 'HT', cls: 'bg-[#26262B] text-[#D4D4D8]' },
  };
  return map[stack] ?? { code: 'DP', cls: 'bg-[#26262B] text-[#D4D4D8]' };
}

export const ProjectsPage: React.FC<ProjectsPageProps> = ({
  user,
  initialSearch = '',
  openCreateNonce = 0,
  onOpenProject,
}) => {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [stackFilter, setStackFilter] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (openCreateNonce > 0 && canCreate) {
      setShowCreate(true);
    }
  }, [openCreateNonce, canCreate]);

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
    } finally {
      setLoading(false);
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
      onOpenProject(res.project.id, res.project.domain);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#F4F4F5]">
            Domains & Projects
          </h1>
          <p className="mt-1 text-[14px] text-[#A1A1AA]">
            Manage HestiaCP domains, GitHub pipelines, Auto-SSL, and stack configurations.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="dm-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-[13px]"
          >
            <Plus className="h-4 w-4" />
            New Domain / Project
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#F87171]/30 bg-[#F87171]/10 px-4 py-3 text-[13px] text-[#F87171]">
          {error}
        </div>
      )}

      {/* Search + Stack Filter + Grid/Table View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
          <input
            id="projects-search"
            name="search"
            aria-label="Search domains and projects"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search domain, project name, or GitHub repository..."
            className="dm-input w-full py-2.5 pr-3 pl-10 text-[13px]"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <select
            id="projects-stack-filter"
            name="stackFilter"
            aria-label="Filter by tech stack"
            value={stackFilter}
            onChange={(e) => setStackFilter(e.target.value)}
            className="dm-input px-3.5 py-2.5 text-[13px]"
          >
            <option value="">All Tech Stacks</option>
            {STACK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-xl border border-[#26262B] bg-[#141416] p-1">
            <button
              type="button"
              aria-label="Card grid view"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg p-1.5 transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[#26262B] text-[#F4F4F5]'
                  : 'text-[#71717A] hover:text-[#F4F4F5]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Table view"
              onClick={() => setViewMode('table')}
              className={`rounded-lg p-1.5 transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#26262B] text-[#F4F4F5]'
                  : 'text-[#71717A] hover:text-[#F4F4F5]'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Projects Display */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="dm-card h-44 animate-pulse" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="dm-card py-16 text-center">
          <p className="text-[15px] font-medium text-[#F4F4F5]">No domains match your filter</p>
          <p className="mt-1 text-[13px] text-[#71717A]">
            Sync your HestiaCP server or create a new domain to start deploying.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const av = getStackAvatar(p.stackType);
            return (
              <div
                key={p.id}
                onClick={() => onOpenProject(p.id, p.domain)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenProject(p.id, p.domain);
                  }
                }}
                className="dm-card-interactive flex cursor-pointer flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-[12px] font-bold ${av.cls}`}
                      >
                        {av.code}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {p.sslEnabled ? (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                          ) : (
                            <Globe className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                          )}
                          <span className="truncate text-[14px] font-semibold text-[#F4F4F5]">
                            {p.domain}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                          {p.hestiaUser}
                          {p.assignedPort ? ` · :${p.assignedPort}` : ''}
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={p.status} />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <StackBadge stack={p.stackType} />
                    {p.autoDeploy && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                        <Zap className="h-2.5 w-2.5" /> Auto Deploy
                      </span>
                    )}
                  </div>

                  <div className="mt-3.5 flex items-center gap-1.5 font-mono text-[11px] text-[#A1A1AA]">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                    <span className="truncate">
                      {p.githubRepoFullName || p.repoUrl
                        ? `${p.githubRepoFullName ?? p.repoUrl} · ${p.branch}`
                        : 'No repository connected'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#26262B] pt-3 text-[12px]">
                  <span className="font-mono text-[11px] text-[#71717A]">
                    {p.lastDeployedAt ? formatRelativeTime(p.lastDeployedAt) : 'Not deployed yet'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#22D3EE]">
                    Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="dm-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead>
              <tr className="border-b border-[#26262B] bg-[#141416] text-[11px] font-semibold tracking-wider text-[#71717A] uppercase">
                <th className="px-5 py-3.5">Domain</th>
                <th className="px-4 py-3.5">Stack</th>
                <th className="px-4 py-3.5">Repository / Branch</th>
                <th className="px-4 py-3.5">Auto Deploy</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-5 py-3.5">Last Deployed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#26262B] text-[14px]">
              {projects.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onOpenProject(p.id, p.domain)}
                  className="cursor-pointer transition-colors hover:bg-[#1F1F24]"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      {p.sslEnabled ? (
                        <Lock className="h-4 w-4 text-[#22C55E]" />
                      ) : (
                        <Globe className="h-4 w-4 text-[#71717A]" />
                      )}
                      <div>
                        <div className="font-medium text-[#F4F4F5]">{p.domain}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          {p.hestiaUser}
                          {p.assignedPort ? ` · :${p.assignedPort}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <StackBadge stack={p.stackType} />
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[12px] text-[#A1A1AA]">
                    {p.githubRepoFullName || p.repoUrl
                      ? `${p.githubRepoFullName ?? p.repoUrl} · ${p.branch}`
                      : 'Not connected'}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        p.autoDeploy ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#27272A] text-[#A1A1AA]'
                      }`}
                    >
                      {p.autoDeploy ? 'ON' : 'OFF'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-5 py-3.5 text-[13px] text-[#A1A1AA] tabular-nums">
                    {formatRelativeTime(p.lastDeployedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Project / Domain Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="dm-card max-h-[90vh] w-full max-w-xl overflow-y-auto p-6">
            <div className="mb-5 flex items-center justify-between border-b border-[#26262B] pb-4">
              <div>
                <h2 className="font-display text-[18px] font-semibold text-[#F4F4F5]">
                  New Domain / Project
                </h2>
                <p className="text-[13px] text-[#A1A1AA]">
                  Provision a HestiaCP domain and link a zero-downtime Git pipeline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#222226] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} autoComplete="off" className="space-y-4 text-[13px]">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="proj-domain" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Domain Name *
                  </label>
                  <input
                    id="proj-domain"
                    name="domain"
                    required
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="api.client.com"
                    className="dm-input w-full px-3.5 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="proj-name" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Project Name
                  </label>
                  <input
                    id="proj-name"
                    name="projectName"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Client Checkout API"
                    className="dm-input w-full px-3.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="proj-server" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Target Server
                  </label>
                  <select
                    id="proj-server"
                    name="serverId"
                    value={serverId}
                    onChange={(e) => setServerId(e.target.value)}
                    className="dm-input w-full px-3.5 py-2"
                  >
                    {servers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.hostname})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-huser" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    HestiaCP User *
                  </label>
                  <input
                    id="proj-huser"
                    name="hestiaUser"
                    required
                    value={hestiaUser}
                    onChange={(e) => setHestiaUser(e.target.value)}
                    placeholder="admin"
                    className="dm-input w-full px-3.5 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="proj-stack" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Tech Stack *
                  </label>
                  <select
                    id="proj-stack"
                    name="stackType"
                    value={stackType}
                    onChange={(e) => setStackType(e.target.value)}
                    className="dm-input w-full px-3.5 py-2"
                  >
                    {STACK_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="proj-auth" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Git Auth Mode
                  </label>
                  <select
                    id="proj-auth"
                    name="gitAuthMode"
                    value={gitAuthMode}
                    onChange={(e) =>
                      setGitAuthMode(
                        e.target.value as 'GITHUB_APP' | 'SSH_DEPLOY_KEY' | 'HTTPS_PUBLIC',
                      )
                    }
                    className="dm-input w-full px-3.5 py-2"
                  >
                    <option value="GITHUB_APP">GitHub App (Organization)</option>
                    <option value="SSH_DEPLOY_KEY">SSH Deploy Key (Any Private Repo)</option>
                    <option value="HTTPS_PUBLIC">Public HTTPS Git Repo</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="proj-repo" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Git Repository URL
                </label>
                <input
                  id="proj-repo"
                  name="repoUrl"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/your-org/project.git"
                  className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="proj-branch" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Branch
                  </label>
                  <input
                    id="proj-branch"
                    name="branch"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor="proj-root" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Monorepo Subdirectory
                  </label>
                  <input
                    id="proj-root"
                    name="rootDirectory"
                    value={rootDirectory}
                    onChange={(e) => setRootDirectory(e.target.value)}
                    placeholder="e.g. apps/api"
                    className="dm-input w-full px-3.5 py-2 font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-[#A1A1AA]">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={provisionInHestia}
                    onChange={(e) => setProvisionInHestia(e.target.checked)}
                  />
                  Provision in HestiaCP
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enableSsl}
                    onChange={(e) => setEnableSsl(e.target.checked)}
                  />
                  Auto Let&apos;s Encrypt SSL
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={autoDeploy}
                    onChange={(e) => setAutoDeploy(e.target.checked)}
                  />
                  Auto-Deploy on Push
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#26262B] pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="dm-btn-secondary px-4 py-2"
                >
                  Cancel
                </button>
                <button type="submit" disabled={creating} className="dm-btn-primary px-4 py-2">
                  {creating ? 'Creating...' : 'Create Domain'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
