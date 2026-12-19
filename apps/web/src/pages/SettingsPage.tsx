import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  GitBranch,
  Pencil,
  Plug,
  Search,
  Server,
  ShieldCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { StatusBadge } from '../components/Badges';
import { McpTokensPanel } from '../components/McpTokensPanel';
import { apiFetch, formatRelativeTime, type SessionUser } from '../lib/api';

type UserRole = 'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER';

interface SettingsPageProps {
  user: SessionUser;
  onGitHubChanged: () => void;
}

interface TeamRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  _count?: { projectMembers: number };
}

interface ProjectSummaryRow {
  id: string;
  domain: string;
  name: string;
  stackType: string;
}

interface MemberPerm {
  canDeploy: boolean;
  canEditEnv: boolean;
}

const ROLE_HELP: Record<UserRole, string> = {
  ADMIN:
    'Full platform control: team, GitHub App, servers, domains, .env, deploys, and audit logs.',
  OPERATOR:
    'Full access to all servers and domains (deploy, .env, SSL). Cannot edit team or GitHub App.',
  DEVELOPER: 'Access restricted to assigned domains only, with per-domain Deploy and .env toggles.',
  VIEWER: 'Read-only access to assigned domains, deployment history, and logs.',
};

const ROLE_BADGE_STYLES: Record<UserRole, string> = {
  ADMIN: 'bg-[#1D2A44] text-[#60A5FA] border border-[#3B82F6]/30',
  OPERATOR: 'bg-[#162730] text-[#22D3EE] border border-[#22D3EE]/25',
  DEVELOPER: 'bg-[#222226] text-[#D4D4D8] border border-[#34343B]',
  VIEWER: 'bg-[#1B1B1F] text-[#A1A1AA] border border-[#2C2C32]',
};

interface AuditRow {
  id: string;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  createdAt: string;
}

interface HealthInfo {
  status: string;
  brokerMode: string;
  checks: { postgres: string; redis: string; broker: string };
}

type SettingsTab = 'health' | 'github' | 'mcp' | 'team' | 'audit';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, onGitHubChanged }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('health');
  const [ghStatus, setGhStatus] = useState<{
    connected: boolean;
    appId?: string;
    orgName?: string;
    installationId?: string;
  }>({ connected: false });
  const [team, setTeam] = useState<TeamRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [appId, setAppId] = useState('');
  const [installationId, setInstallationId] = useState('');
  const [orgName, setOrgName] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [privateKeyPem, setPrivateKeyPem] = useState('');

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('DEVELOPER');

  // Edit team member modal state
  const [editingMember, setEditingMember] = useState<TeamRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('DEVELOPER');
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [allProjects, setAllProjects] = useState<ProjectSummaryRow[]>([]);
  const [memberPerms, setMemberPerms] = useState<Record<string, MemberPerm>>({});
  const [domainSearch, setDomainSearch] = useState('');
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [savingMember, setSavingMember] = useState(false);

  const isAdmin = user.role === 'ADMIN';
  const globalWebhookUrl = `${window.location.origin}/api/webhooks/github`;

  const load = useCallback(async () => {
    try {
      const [gh, hlth] = await Promise.all([
        apiFetch<typeof ghStatus>('/github/status'),
        apiFetch<HealthInfo>('/health'),
      ]);
      setGhStatus(gh);
      setHealth(hlth);
      if (isAdmin) {
        const [t, a] = await Promise.all([
          apiFetch<TeamRow[]>('/team'),
          apiFetch<AuditRow[]>('/audit-logs'),
        ]);
        setTeam(t);
        setAuditLogs(a);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    }
  }, [isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/github/config', {
        method: 'POST',
        body: JSON.stringify({
          appId,
          installationId,
          orgName,
          webhookSecret,
          privateKeyPem,
        }),
      });
      setPrivateKeyPem('');
      setWebhookSecret('');
      setNotice('GitHub App credentials encrypted and saved.');
      onGitHubChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save GitHub App');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/team', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          password: newPassword,
          role: newRole,
        }),
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNotice('Team member account created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team member');
    }
  };

  const openEditMember = async (member: TeamRow) => {
    setError(null);
    setNotice(null);
    setEditingMember(member);
    setEditName(member.name);
    setEditRole(member.role);
    setEditActive(member.isActive);
    setEditPassword('');
    setShowEditPassword(false);
    setDomainSearch('');
    setMemberPerms({});
    setLoadingAccess(true);
    try {
      const [access, projects] = await Promise.all([
        apiFetch<{
          memberships: Array<{ projectId: string; canDeploy: boolean; canEditEnv: boolean }>;
        }>(`/team/${member.id}/access`),
        apiFetch<ProjectSummaryRow[]>('/projects'),
      ]);
      const permMap: Record<string, MemberPerm> = {};
      for (const m of access.memberships) {
        permMap[m.projectId] = { canDeploy: m.canDeploy, canEditEnv: m.canEditEnv };
      }
      setAllProjects(projects);
      setMemberPerms(permMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load member permissions');
    } finally {
      setLoadingAccess(false);
    }
  };

  const closeEditMember = useCallback(() => {
    setEditingMember(null);
    setEditPassword('');
    setDomainSearch('');
  }, []);

  useEffect(() => {
    if (!editingMember) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeEditMember();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingMember, closeEditMember]);

  const toggleProjectAssignment = (projectId: string) => {
    setMemberPerms((prev) => {
      const next = { ...prev };
      if (next[projectId]) {
        delete next[projectId];
      } else {
        next[projectId] = {
          canDeploy: editRole !== 'VIEWER',
          canEditEnv: false,
        };
      }
      return next;
    });
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setError(null);
    setNotice(null);
    setSavingMember(true);
    try {
      const payload: Record<string, unknown> = {
        name: editName.trim(),
        role: editRole,
        isActive: editActive,
      };
      if (editPassword.trim().length > 0) {
        payload['password'] = editPassword;
      }

      await apiFetch(`/team/${editingMember.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (editRole === 'DEVELOPER' || editRole === 'VIEWER') {
        const memberships = Object.entries(memberPerms).map(([projectId, perm]) => ({
          projectId,
          canDeploy: editRole === 'VIEWER' ? false : perm.canDeploy,
          canEditEnv: editRole === 'VIEWER' ? false : perm.canEditEnv,
        }));
        await apiFetch(`/team/${editingMember.id}/access`, {
          method: 'PUT',
          body: JSON.stringify({ memberships }),
        });
      }

      setNotice(
        `Updated ${editName.trim()}${editPassword.trim() ? ' (password reset & old sessions revoked)' : ''}.`,
      );
      closeEditMember();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update team member');
    } finally {
      setSavingMember(false);
    }
  };

  const filteredProjects = allProjects.filter((p) => {
    const q = domainSearch.trim().toLowerCase();
    if (!q) return true;
    return p.domain.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
  });

  const assignedCount = Object.keys(memberPerms).length;

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'health', label: 'System Health', icon: Activity },
    { id: 'github', label: 'GitHub App', icon: GitBranch },
    { id: 'mcp', label: 'MCP & API Tokens', icon: Plug },
    { id: 'team', label: `Team & RBAC (${team.length})`, icon: Users, adminOnly: true },
    { id: 'audit', label: 'Audit Trail', icon: ShieldCheck, adminOnly: true },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#F4F4F5]">
          Settings & Security
        </h1>
        <p className="mt-1 text-[14px] text-[#A1A1AA]">
          Configure GitHub App integration, team access roles, service health, and security logs.
        </p>
      </div>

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

      {/* Segmented Navigation Bar */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#26262B] bg-[#141416] p-1">
        {tabs
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-colors ${
                  active ? 'bg-[#26262B] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* TAB 1: System Health */}
      {activeTab === 'health' && health && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            {[
              {
                key: 'postgres',
                label: 'PostgreSQL Database',
                desc: 'Primary state & indexed catalog',
                icon: Database,
                status: health.checks.postgres,
              },
              {
                key: 'redis',
                label: 'Redis Queue & PubSub',
                desc: 'BullMQ jobs & live SSE streams',
                icon: Zap,
                status: health.checks.redis,
              },
              {
                key: 'broker',
                label: 'HestiaCP Root Broker',
                desc: `Connector mode: ${health.brokerMode}`,
                icon: Server,
                status: health.checks.broker,
              },
            ].map((item) => {
              const Icon = item.icon;
              const up = item.status === 'up';
              return (
                <div key={item.key} className="dm-card flex items-start justify-between p-6">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                        up
                          ? 'border-[#22D3EE]/20 bg-[#162730] text-[#22D3EE]'
                          : 'border-[#F87171]/25 bg-[#2A1B1D] text-[#F87171]'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="font-display text-[15px] font-semibold text-[#F4F4F5]">
                        {item.label}
                      </div>
                      <div className="mt-0.5 text-[12px] text-[#71717A]">{item.desc}</div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      up ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEE2E2] text-[#B91C1C]'
                    }`}
                  >
                    {up ? 'Healthy' : 'Down'}
                  </span>
                </div>
              );
            })}
          </div>

          <section className="dm-card p-6">
            <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
              Global Webhook Endpoint
            </h2>
            <p className="mt-1 text-[13px] text-[#A1A1AA]">
              Configure this URL in your GitHub App settings with{' '}
              <code className="font-mono text-[12px] text-[#F4F4F5]">application/json</code> payload
              and your HMAC-SHA256 webhook secret.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl border border-[#26262B] bg-[#141416] px-4 py-2.5 font-mono text-[12px] text-[#22D3EE]">
                {globalWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(globalWebhookUrl);
                  setCopiedWebhook(true);
                  setTimeout(() => setCopiedWebhook(false), 1500);
                }}
                className="dm-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[12px]"
              >
                {copiedWebhook ? (
                  <Check className="h-4 w-4 text-[#22C55E]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedWebhook ? 'Copied' : 'Copy'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: GitHub App */}
      {activeTab === 'github' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="dm-card space-y-4 p-6 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
                Integration Status
              </h2>
              <StatusBadge status={ghStatus.connected ? 'ACTIVE' : 'READY'} />
            </div>
            <p className="text-[13px] leading-relaxed text-[#A1A1AA]">
              Connect a GitHub App to grant DeployManager short-lived read-only tokens for cloning
              private organization repositories and verifying signed push webhooks.
            </p>
            <div className="space-y-2.5 rounded-xl border border-[#26262B] bg-[#141416] p-4 text-[12px]">
              <div className="font-semibold text-[#F4F4F5]">Required GitHub App Permissions</div>
              <ul className="space-y-1.5 text-[#A1A1AA]">
                <li>• Repository Contents: Read-only</li>
                <li>• Metadata: Read-only</li>
                <li>• Subscribe to event: Push</li>
              </ul>
            </div>
            <div className="text-[12px] text-[#71717A]">
              Per-project ED25519 SSH Deploy Keys remain available for standalone or client-owned
              repositories without connecting a global GitHub App.
            </div>
          </section>

          <section className="dm-card p-6 lg:col-span-7">
            <h2 className="mb-4 font-display text-[17px] font-semibold text-[#F4F4F5]">
              GitHub App Credentials
            </h2>
            {isAdmin ? (
              <form
                onSubmit={handleSaveGitHub}
                autoComplete="off"
                className="space-y-4 text-[13px]"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="gh-app-id" className="mb-1.5 block font-medium text-[#A1A1AA]">
                      App ID *
                    </label>
                    <input
                      id="gh-app-id"
                      name="githubAppId"
                      autoComplete="off"
                      required
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                      placeholder="e.g. 982145"
                      className="dm-input w-full px-3.5 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="gh-inst-id" className="mb-1.5 block font-medium text-[#A1A1AA]">
                      Installation ID *
                    </label>
                    <input
                      id="gh-inst-id"
                      name="githubInstallationId"
                      autoComplete="off"
                      required
                      value={installationId}
                      onChange={(e) => setInstallationId(e.target.value)}
                      placeholder="e.g. 54120987"
                      className="dm-input w-full px-3.5 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="gh-org" className="mb-1.5 block font-medium text-[#A1A1AA]">
                      Organization
                    </label>
                    <input
                      id="gh-org"
                      name="githubOrgName"
                      autoComplete="off"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="YourAgencyOrg"
                      className="dm-input w-full px-3.5 py-2"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="gh-webhook-secret"
                    className="mb-1.5 block font-medium text-[#A1A1AA]"
                  >
                    Webhook Secret *
                  </label>
                  <input
                    id="gh-webhook-secret"
                    name="githubWebhookSecret"
                    autoComplete="new-password"
                    required
                    type="password"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    placeholder="HMAC-SHA256 signing secret"
                    className="dm-input w-full px-3.5 py-2"
                  />
                </div>

                <div>
                  <label htmlFor="gh-pem" className="mb-1.5 block font-medium text-[#A1A1AA]">
                    Private Key (PEM) *
                  </label>
                  <textarea
                    id="gh-pem"
                    name="githubPrivateKeyPem"
                    required
                    rows={5}
                    value={privateKeyPem}
                    onChange={(e) => setPrivateKeyPem(e.target.value)}
                    placeholder="-----BEGIN RSA PRIVATE KEY-----"
                    className="dm-input w-full p-3.5 font-mono text-[12px]"
                  />
                </div>

                <button type="submit" className="dm-btn-primary px-5 py-2.5 text-[13px]">
                  Encrypt & Save Credentials
                </button>
              </form>
            ) : (
              <p className="text-[13px] text-[#A1A1AA]">
                Only administrators can update global GitHub App credentials.
              </p>
            )}
          </section>
        </div>
      )}

      {/* TAB: MCP & API Tokens */}
      {activeTab === 'mcp' && <McpTokensPanel user={user} />}

      {/* TAB 3: Team & RBAC */}
      {activeTab === 'team' && isAdmin && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="dm-card p-6 lg:col-span-7">
            <h2 className="mb-4 font-display text-[17px] font-semibold text-[#F4F4F5]">
              Team Members ({team.length})
            </h2>
            <div className="divide-y divide-[#26262B]">
              {team.map((m) => {
                const isElevated = m.role === 'ADMIN' || m.role === 'OPERATOR';
                const count = m._count?.projectMembers ?? 0;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-wrap items-center justify-between gap-3 py-3.5 ${
                      m.isActive ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#34343B] bg-[#222226] font-display text-[12px] font-bold text-[#F4F4F5]">
                        {getInitials(m.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[14px] font-semibold text-[#F4F4F5]">
                            {m.name}
                          </span>
                          {m.id === user.id && (
                            <span className="rounded bg-[#222226] px-1.5 py-0.5 text-[10px] font-medium text-[#71717A]">
                              You
                            </span>
                          )}
                          {!m.isActive && (
                            <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="truncate font-mono text-[12px] text-[#71717A]">
                          {m.email} ·{' '}
                          <span className="font-sans text-[#A1A1AA]">
                            {isElevated
                              ? 'All domains'
                              : `${count} assigned domain${count === 1 ? '' : 's'}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold ${ROLE_BADGE_STYLES[m.role] ?? ROLE_BADGE_STYLES.DEVELOPER}`}
                      >
                        {m.role}
                      </span>
                      <button
                        type="button"
                        onClick={() => void openEditMember(m)}
                        className="dm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <form
            onSubmit={handleCreateUser}
            autoComplete="off"
            className="dm-card space-y-4 p-6 text-[13px] lg:col-span-5"
          >
            <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
              Add Team Member
            </h2>
            <div>
              <label htmlFor="team-name" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Full Name *
              </label>
              <input
                id="team-name"
                name="teamFullName"
                autoComplete="off"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Priya Sharma"
                className="dm-input w-full px-3.5 py-2"
              />
            </div>
            <div>
              <label htmlFor="team-email" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Email Address *
              </label>
              <input
                id="team-email"
                name="teamEmail"
                autoComplete="off"
                required
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="developer@yourdomain.com"
                className="dm-input w-full px-3.5 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="team-password" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Password *
                </label>
                <input
                  id="team-password"
                  name="teamPassword"
                  autoComplete="new-password"
                  required
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars"
                  className="dm-input w-full px-3.5 py-2"
                />
              </div>
              <div>
                <label htmlFor="team-role" className="mb-1.5 block font-medium text-[#A1A1AA]">
                  Role
                </label>
                <select
                  id="team-role"
                  name="teamRole"
                  value={newRole}
                  onChange={(e) =>
                    setNewRole(e.target.value as 'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER')
                  }
                  className="dm-input w-full px-3.5 py-2"
                >
                  <option value="DEVELOPER">Developer</option>
                  <option value="OPERATOR">Operator</option>
                  <option value="ADMIN">Admin</option>
                  <option value="VIEWER">Viewer</option>
                </select>
              </div>
            </div>
            <button type="submit" className="dm-btn-primary w-full py-2.5 text-[13px]">
              Create Account
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: Audit Trail */}
      {activeTab === 'audit' && isAdmin && (
        <section className="dm-card overflow-hidden">
          <div className="border-b border-[#26262B] px-6 py-4">
            <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
              Security Audit Trail
            </h2>
          </div>
          <div className="divide-y divide-[#26262B]">
            {auditLogs.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-[13px] hover:bg-[#1F1F24]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-md border border-[#2C2C32] bg-[#141416] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#22D3EE]">
                    {a.action}
                  </span>
                  <span className="truncate text-[#A1A1AA]">
                    {a.actorEmail ?? 'system'} ·{' '}
                    <span className="text-[#71717A]">{a.resourceType}</span>
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                  {formatRelativeTime(a.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Edit Team Member & Permissions Modal */}
      {editingMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={closeEditMember}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-member-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#26262B] bg-[#19191C]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#26262B] px-6 py-4">
              <div>
                <h2
                  id="edit-member-title"
                  className="font-display text-[18px] font-semibold text-[#F4F4F5]"
                >
                  Edit Team Member
                </h2>
                <p className="mt-0.5 font-mono text-[12px] text-[#71717A]">{editingMember.email}</p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={closeEditMember}
                className="rounded-lg p-1.5 text-[#A1A1AA] transition-colors hover:bg-[#26262B] hover:text-[#F4F4F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveMember}
              autoComplete="off"
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="space-y-5 overflow-y-auto px-6 py-5 text-[13px]">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="edit-member-name"
                      className="mb-1.5 block font-medium text-[#A1A1AA]"
                    >
                      Full Name
                    </label>
                    <input
                      id="edit-member-name"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="dm-input w-full px-3.5 py-2"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-member-role"
                      className="mb-1.5 block font-medium text-[#A1A1AA]"
                    >
                      Role
                    </label>
                    <select
                      id="edit-member-role"
                      value={editRole}
                      disabled={editingMember.id === user.id}
                      onChange={(e) => setEditRole(e.target.value as UserRole)}
                      className="dm-input w-full px-3.5 py-2 disabled:opacity-60"
                    >
                      <option value="ADMIN">Admin</option>
                      <option value="OPERATOR">Operator</option>
                      <option value="DEVELOPER">Developer</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5 text-[12px] text-[#A1A1AA]">
                  {ROLE_HELP[editRole]}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="edit-member-password"
                      className="mb-1.5 block font-medium text-[#A1A1AA]"
                    >
                      New Password <span className="text-[#71717A]">(leave blank to keep)</span>
                    </label>
                    <div className="relative">
                      <input
                        id="edit-member-password"
                        type={showEditPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        minLength={8}
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder="Min 8 chars"
                        className="dm-input w-full py-2 pr-10 pl-3.5"
                      />
                      <button
                        type="button"
                        aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowEditPassword((v) => !v)}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#71717A] hover:text-[#F4F4F5]"
                      >
                        {showEditPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block font-medium text-[#A1A1AA]">Account Status</span>
                    <button
                      type="button"
                      disabled={editingMember.id === user.id}
                      onClick={() => setEditActive((v) => !v)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-[13px] font-medium transition-colors disabled:opacity-50 ${
                        editActive
                          ? 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#4ADE80]'
                          : 'border-[#F87171]/30 bg-[#F87171]/10 text-[#F87171]'
                      }`}
                    >
                      <span>{editActive ? 'Active' : 'Deactivated'}</span>
                      <span className="font-mono text-[11px]">
                        {editingMember.id === user.id ? 'Locked (Self)' : 'Click to toggle'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Domain Access & Permissions Matrix */}
                {editRole === 'ADMIN' || editRole === 'OPERATOR' ? (
                  <div className="rounded-xl border border-[#22D3EE]/20 bg-[#162730]/50 px-4 py-3 text-[12px] text-[#A1A1AA]">
                    <span className="font-semibold text-[#22D3EE]">{editRole}</span> accounts
                    automatically have full access to all hosted domains.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#F4F4F5]">
                          Assigned Domains & Permissions ({assignedCount})
                        </div>
                        <div className="text-[12px] text-[#71717A]">
                          Select domains this member can view and configure per-domain actions.
                        </div>
                      </div>
                      <div className="relative w-full sm:w-56">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
                        <input
                          value={domainSearch}
                          onChange={(e) => setDomainSearch(e.target.value)}
                          placeholder="Filter domains..."
                          className="dm-input w-full py-1.5 pr-3 pl-8 text-[12px]"
                        />
                      </div>
                    </div>

                    {loadingAccess ? (
                      <div className="h-32 animate-pulse rounded-xl border border-[#26262B] bg-[#141416]" />
                    ) : (
                      <div className="max-h-60 divide-y divide-[#26262B] overflow-y-auto rounded-xl border border-[#26262B] bg-[#141416]">
                        {filteredProjects.length === 0 ? (
                          <div className="px-4 py-6 text-center text-[12px] text-[#71717A]">
                            No domains match your filter.
                          </div>
                        ) : (
                          filteredProjects.map((proj) => {
                            const perm = memberPerms[proj.id];
                            const assigned = Boolean(perm);
                            return (
                              <div
                                key={proj.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[#1C1C20]"
                              >
                                <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={assigned}
                                    onChange={() => toggleProjectAssignment(proj.id)}
                                    className="h-4 w-4 rounded accent-[#2563EB]"
                                  />
                                  <span className="truncate font-mono text-[12.5px] text-[#F4F4F5]">
                                    {proj.domain}
                                  </span>
                                </label>

                                {assigned && editRole === 'DEVELOPER' && (
                                  <div className="flex items-center gap-3 text-[11.5px]">
                                    <label className="flex cursor-pointer items-center gap-1.5 text-[#A1A1AA]">
                                      <input
                                        type="checkbox"
                                        checked={perm.canDeploy}
                                        onChange={(e) =>
                                          setMemberPerms((prev) => ({
                                            ...prev,
                                            [proj.id]: {
                                              ...prev[proj.id]!,
                                              canDeploy: e.target.checked,
                                            },
                                          }))
                                        }
                                        className="h-3.5 w-3.5 rounded accent-[#22C55E]"
                                      />
                                      Deploy
                                    </label>
                                    <label className="flex cursor-pointer items-center gap-1.5 text-[#A1A1AA]">
                                      <input
                                        type="checkbox"
                                        checked={perm.canEditEnv}
                                        onChange={(e) =>
                                          setMemberPerms((prev) => ({
                                            ...prev,
                                            [proj.id]: {
                                              ...prev[proj.id]!,
                                              canEditEnv: e.target.checked,
                                            },
                                          }))
                                        }
                                        className="h-3.5 w-3.5 rounded accent-[#F59E0B]"
                                      />
                                      Edit .env
                                    </label>
                                  </div>
                                )}
                                {assigned && editRole === 'VIEWER' && (
                                  <span className="text-[11px] text-[#71717A]">Read-only</span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#26262B] bg-[#141416] px-6 py-3.5">
                <button
                  type="button"
                  onClick={closeEditMember}
                  className="dm-btn-secondary px-4 py-2 text-[13px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMember}
                  className="dm-btn-primary px-5 py-2 text-[13px]"
                >
                  {savingMember ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
