import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  GitBranch,
  Server,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { StatusBadge } from '../components/Badges';
import { apiFetch, formatRelativeTime, type SessionUser } from '../lib/api';

interface SettingsPageProps {
  user: SessionUser;
  onGitHubChanged: () => void;
}

interface TeamRow {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
}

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

type SettingsTab = 'health' | 'github' | 'team' | 'audit';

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
  const [newRole, setNewRole] = useState<'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER'>(
    'DEVELOPER',
  );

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

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'health', label: 'System Health', icon: Activity },
    { id: 'github', label: 'GitHub App', icon: GitBranch },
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

      {/* TAB 3: Team & RBAC */}
      {activeTab === 'team' && isAdmin && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="dm-card p-6 lg:col-span-7">
            <h2 className="mb-4 font-display text-[17px] font-semibold text-[#F4F4F5]">
              Team Members ({team.length})
            </h2>
            <div className="divide-y divide-[#26262B]">
              {team.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#34343B] bg-[#222226] font-display text-[12px] font-bold text-[#F4F4F5]">
                      {getInitials(m.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-semibold text-[#F4F4F5]">
                        {m.name}
                      </div>
                      <div className="truncate font-mono text-[12px] text-[#71717A]">{m.email}</div>
                    </div>
                  </div>

                  <span className="rounded-full bg-[#222226] px-3 py-1 font-mono text-[11px] font-semibold text-[#D4D4D8]">
                    {m.role}
                  </span>
                </div>
              ))}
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
    </div>
  );
};
