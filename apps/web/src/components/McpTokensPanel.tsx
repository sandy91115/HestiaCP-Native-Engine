import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Plug, ShieldAlert, Trash2 } from 'lucide-react';
import { apiFetch, formatRelativeTime, type SessionUser } from '../lib/api';

interface ApiTokenRow {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface McpTokensPanelProps {
  user: SessionUser;
}

export const McpTokensPanel: React.FC<McpTokensPanelProps> = ({ user }) => {
  const [tokens, setTokens] = useState<ApiTokenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [accessLevel, setAccessLevel] = useState<'read' | 'deploy'>('read');
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [creating, setCreating] = useState(false);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'token' | 'config' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mcpUrl = `${window.location.origin}/api/mcp`;
  const isViewer = user.role === 'VIEWER';

  const loadTokens = useCallback(async () => {
    try {
      setLoading(true);
      const rows = await apiFetch<ApiTokenRow[]>('/mcp/tokens');
      setTokens(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MCP API tokens');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const copyValue = (text: string, key: 'url' | 'token' | 'config') => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreatedToken(null);
    setCreating(true);
    try {
      const scopes = accessLevel === 'deploy' && !isViewer ? ['read', 'deploy'] : ['read'];
      const days = expiresInDays === 'never' ? null : Number(expiresInDays);
      const res = await apiFetch<{ token: ApiTokenRow; plaintextToken: string }>('/mcp/tokens', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          expiresInDays: days,
        }),
      });
      setCreatedToken(res.plaintextToken);
      setName('');
      setNotice('MCP API token created. Copy it now — it will not be shown again.');
      await loadTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create token');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string, tokenName: string) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/mcp/tokens/${id}`, { method: 'DELETE' });
      setNotice(`Revoked MCP token "${tokenName}".`);
      await loadTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke token');
    }
  };

  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        deploymanager: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${createdToken ?? 'dm_mcp_YOUR_TOKEN_HERE'}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-5">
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

      {createdToken && (
        <section className="space-y-3 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-semibold text-[#FBBF24]">
              New MCP Token (copy once — stored as SHA-256 hash)
            </div>
            <button
              type="button"
              onClick={() => copyValue(createdToken, 'token')}
              className="dm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
            >
              {copiedKey === 'token' ? (
                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedKey === 'token' ? 'Copied' : 'Copy Token'}
            </button>
          </div>
          <code className="block break-all rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5 font-mono text-[12px] text-[#F4F4F5]">
            {createdToken}
          </code>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Endpoint, Setup Config & Tokens List */}
        <div className="space-y-5 lg:col-span-7">
          <section className="dm-card space-y-4 p-6">
            <div className="flex items-center gap-2">
              <Plug className="h-4 w-4 text-[#22D3EE]" />
              <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
                MCP Server Endpoint (Streamable HTTP)
              </h2>
            </div>
            <p className="text-[13px] text-[#A1A1AA]">
              Connect Cursor, Antigravity, or Claude Code to inspect live deployment logs, runtime
              errors, DNS, and server health using your personal RBAC-scoped token.
            </p>

            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl border border-[#26262B] bg-[#141416] px-4 py-2.5 font-mono text-[12px] text-[#22D3EE]">
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => copyValue(mcpUrl, 'url')}
                className="dm-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[12px]"
              >
                {copiedKey === 'url' ? (
                  <Check className="h-4 w-4 text-[#22C55E]" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedKey === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#A1A1AA]">
                  Cursor / Antigravity / Claude MCP Config
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(configSnippet, 'config')}
                  className="inline-flex items-center gap-1 font-medium text-[#22D3EE] hover:underline"
                >
                  {copiedKey === 'config' ? (
                    <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === 'config' ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>
              <pre className="overflow-auto rounded-xl border border-[#26262B] bg-[#141416] p-3.5 font-mono text-[11.5px] text-[#D4D4D8]">
                {configSnippet}
              </pre>
            </div>
          </section>

          <section className="dm-card p-6">
            <h2 className="mb-4 font-display text-[17px] font-semibold text-[#F4F4F5]">
              Your API Tokens ({tokens.filter((t) => !t.revokedAt).length} active)
            </h2>
            {loading ? (
              <div className="h-24 animate-pulse rounded-xl border border-[#26262B] bg-[#141416]" />
            ) : tokens.length === 0 ? (
              <p className="text-[13px] text-[#71717A]">
                No MCP API tokens created yet. Generate one on the right to connect your AI editor.
              </p>
            ) : (
              <div className="divide-y divide-[#26262B]">
                {tokens.map((t) => {
                  const isRevoked = Boolean(t.revokedAt);
                  const isExpired = Boolean(t.expiresAt && new Date(t.expiresAt) < new Date());
                  return (
                    <div
                      key={t.id}
                      className={`flex flex-wrap items-center justify-between gap-3 py-3.5 ${
                        isRevoked || isExpired ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[14px] font-semibold text-[#F4F4F5]">
                            {t.name}
                          </span>
                          {t.scopes.map((s) => (
                            <span
                              key={s}
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                s === 'deploy'
                                  ? 'border border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#FBBF24]'
                                  : 'border border-[#22D3EE]/25 bg-[#162730] text-[#22D3EE]'
                              }`}
                            >
                              {s}
                            </span>
                          ))}
                          {isRevoked && (
                            <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                              Revoked
                            </span>
                          )}
                          {!isRevoked && isExpired && (
                            <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                              Expired
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11.5px] text-[#71717A]">
                          {t.tokenPrefix}•••• ·{' '}
                          <span className="font-sans">
                            {t.lastUsedAt
                              ? `Used ${formatRelativeTime(t.lastUsedAt)}`
                              : 'Never used'}
                            {t.expiresAt
                              ? ` · Expires ${new Date(t.expiresAt).toLocaleDateString()}`
                              : ' · No expiry'}
                          </span>
                        </div>
                      </div>

                      {!isRevoked && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(t.id, t.name)}
                          className="dm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#F87171] hover:border-[#F87171]/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Revoke
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right: Generate Token + Security Boundaries */}
        <div className="space-y-5 lg:col-span-5">
          <form onSubmit={handleCreate} className="dm-card space-y-4 p-6 text-[13px]">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#22D3EE]" />
              <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
                Generate MCP Token
              </h2>
            </div>

            <div>
              <label htmlFor="mcp-token-name" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Token Name *
              </label>
              <input
                id="mcp-token-name"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Antigravity / Cursor Laptop"
                className="dm-input w-full px-3.5 py-2"
              />
            </div>

            <div>
              <label htmlFor="mcp-token-scope" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Permissions Scope
              </label>
              <select
                id="mcp-token-scope"
                value={isViewer ? 'read' : accessLevel}
                disabled={isViewer}
                onChange={(e) => setAccessLevel(e.target.value as 'read' | 'deploy')}
                className="dm-input w-full px-3.5 py-2 disabled:opacity-60"
              >
                <option value="read">Read-only (Recommended) — Logs, Status, DNS, Health</option>
                {!isViewer && (
                  <option value="deploy">
                    Read + Deploy — Includes Trigger Deploy, Rollback & Laravel Actions
                  </option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="mcp-token-expiry" className="mb-1.5 block font-medium text-[#A1A1AA]">
                Expiration
              </label>
              <select
                id="mcp-token-expiry"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                className="dm-input w-full px-3.5 py-2"
              >
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="365">1 year</option>
                <option value="never">Never expire</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="dm-btn-primary w-full py-2.5 text-[13px]"
            >
              {creating ? 'Generating...' : 'Generate API Token'}
            </button>
          </form>

          <section className="dm-card space-y-3 p-6 text-[12px]">
            <div className="flex items-center gap-2 font-semibold text-[#F4F4F5]">
              <ShieldAlert className="h-4 w-4 text-[#22C55E]" />
              Built-in MCP Safety Boundaries
            </div>
            <div className="space-y-1.5 text-[#A1A1AA]">
              <div className="font-medium text-[#D4D4D8]">Read Tools (scope: read)</div>
              <p className="font-mono text-[11px] leading-relaxed text-[#71717A]">
                list_servers · list_projects · get_project_details · list_deployments ·
                get_deployment_logs · get_runtime_logs · check_dns
              </p>
            </div>
            <div className="space-y-1.5 text-[#A1A1AA]">
              <div className="font-medium text-[#D4D4D8]">Action Tools (scope: deploy)</div>
              <p className="font-mono text-[11px] leading-relaxed text-[#71717A]">
                trigger_deploy · run_laravel_action · rollback_release
              </p>
            </div>
            <div className="rounded-xl border border-[#26262B] bg-[#141416] p-3 text-[#71717A]">
              Tokens strictly inherit your RBAC permissions. AI agents can{' '}
              <span className="text-[#F4F4F5]">never</span> read{' '}
              <code className="font-mono text-[#D4D4D8]">.env</code> secret values, delete projects,
              modify team roles, or run arbitrary shell commands.
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
