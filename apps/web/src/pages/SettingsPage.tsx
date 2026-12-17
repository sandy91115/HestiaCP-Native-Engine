import React, { useCallback, useEffect, useState } from 'react';
import { Activity, GitBranch, ShieldCheck, Users } from 'lucide-react';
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

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, onGitHubChanged }) => {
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

  // GitHub App form
  const [appId, setAppId] = useState('');
  const [installationId, setInstallationId] = useState('');
  const [orgName, setOrgName] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [privateKeyPem, setPrivateKeyPem] = useState('');

  // Team create form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER'>(
    'DEVELOPER',
  );

  const isAdmin = user.role === 'ADMIN';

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
      setNotice('Team member created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team member');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-widest text-sky-400 uppercase">
          Platform Operations
        </p>
        <h1 className="mt-1 text-2xl font-bold text-white">Settings & Security</h1>
        <p className="mt-1 text-sm text-slate-400">
          GitHub App credentials, Team RBAC accounts, system health, and security audit trail.
        </p>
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

      {/* System Health */}
      {health && (
        <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="h-4 w-4 text-emerald-400" /> System Health
            </h2>
            <StatusBadge status={health.status === 'ok' ? 'ONLINE' : 'DEGRADED'} />
          </div>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            {Object.entries(health.checks).map(([k, v]) => (
              <div
                key={k}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5"
              >
                <span className="font-medium text-slate-300 capitalize">{k}</span>
                <span className={v === 'up' ? 'font-semibold text-emerald-400' : 'text-rose-400'}>
                  ● {v.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* GitHub App Configuration */}
      <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <GitBranch className="h-4 w-4 text-sky-400" /> GitHub App Integration
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Global Webhook URL:{' '}
              <code className="font-mono text-sky-300">
                {window.location.origin}/api/webhooks/github
              </code>
            </p>
          </div>
          <StatusBadge status={ghStatus.connected ? 'ACTIVE' : 'READY'} />
        </div>

        {isAdmin ? (
          <form onSubmit={handleSaveGitHub} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                required
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder="GitHub App ID"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
              <input
                required
                value={installationId}
                onChange={(e) => setInstallationId(e.target.value)}
                placeholder="Installation ID"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Organization Name (optional)"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
            </div>
            <input
              required
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="Webhook Secret (used for HMAC-SHA256 verification)"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
            <textarea
              required
              rows={4}
              value={privateKeyPem}
              onChange={(e) => setPrivateKeyPem(e.target.value)}
              placeholder="-----BEGIN RSA PRIVATE KEY----- ..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] text-white"
            />
            <button
              type="submit"
              className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400"
            >
              Save Encrypted GitHub App Credentials
            </button>
          </form>
        ) : (
          <p className="text-xs text-slate-400">
            Only administrators can modify global GitHub App credentials.
          </p>
        )}
      </div>

      {/* Team RBAC */}
      {isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <Users className="h-4 w-4 text-sky-400" /> Team Members ({team.length})
            </h2>
            <div className="divide-y divide-slate-800/80 text-xs">
              {team.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-semibold text-white">{m.name}</div>
                    <div className="text-[11px] text-slate-400">{m.email}</div>
                  </div>
                  <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
                    {m.role}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="space-y-3 rounded-xl border border-slate-800 bg-[#0c1222] p-5 text-xs"
          >
            <h2 className="text-sm font-semibold text-white">Add Team Member</h2>
            <input
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
            <input
              required
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="developer@yourdomain.com"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Password (min 8)"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
              <select
                value={newRole}
                onChange={(e) =>
                  setNewRole(e.target.value as 'ADMIN' | 'OPERATOR' | 'DEVELOPER' | 'VIEWER')
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              >
                <option value="DEVELOPER">DEVELOPER</option>
                <option value="OPERATOR">OPERATOR</option>
                <option value="ADMIN">ADMIN</option>
                <option value="VIEWER">VIEWER</option>
              </select>
            </div>
            <button
              type="submit"
              className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400"
            >
              Create Account
            </button>
          </form>
        </div>
      )}

      {/* Audit Log */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-sky-400" /> Recent Audit Trail
          </h2>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70 text-xs">
            {auditLogs.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-mono font-semibold text-sky-300">{a.action}</span>
                  <span className="ml-2 text-slate-400">
                    by {a.actorEmail ?? 'system'} ({a.resourceType})
                  </span>
                </div>
                <span className="text-slate-500">{formatRelativeTime(a.createdAt)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
