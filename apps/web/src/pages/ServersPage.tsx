import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Server as ServerIcon,
  Terminal,
  Users,
} from 'lucide-react';
import { StatusBadge } from '../components/Badges';
import { apiFetch, formatRelativeTime, type ServerRow } from '../lib/api';

export const ServersPage: React.FC = () => {
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setServers(await apiFetch<ServerRow[]>('/servers'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load servers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async (id: string) => {
    setSyncingId(id);
    setError(null);
    try {
      await apiFetch(`/servers/${id}/sync`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingId(null);
    }
  };

  const primary = servers[0];
  const primaryTel = primary?.telemetryJson;
  const totalRamPct =
    primaryTel && primaryTel.memoryTotalMb > 0
      ? Math.round(
          ((primaryTel.memoryTotalMb - primaryTel.memoryFreeMb) / primaryTel.memoryTotalMb) * 100,
        )
      : 0;
  const onlineCount = servers.filter((s) => s.status === 'ONLINE').length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#F4F4F5]">
            Servers & Infrastructure
          </h1>
          <p className="mt-1 text-[14px] text-[#A1A1AA]">
            Live HestiaCP VPS resource telemetry, installed runtimes, and core daemon status.
          </p>
        </div>

        {primary && (
          <button
            type="button"
            onClick={() => handleSync(primary.id)}
            disabled={syncingId === primary.id}
            className="dm-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-[13px]"
          >
            <RefreshCw className={`h-4 w-4 ${syncingId === primary.id ? 'animate-spin' : ''}`} />
            {syncingId === primary.id ? 'Syncing Node...' : 'Sync Primary Node'}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#F87171]/30 bg-[#F87171]/10 px-4 py-3 text-[13px] text-[#F87171]">
          {error}
        </div>
      )}

      {/* Fleet Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="dm-card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#22D3EE]/20 bg-[#162730]">
              <ServerIcon className="h-5 w-5 text-[#22D3EE]" />
            </div>
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Connected Nodes</div>
              <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {servers.length}
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#15803D]">
            {onlineCount} Online
          </span>
        </div>

        <div className="dm-card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#2563EB]/25 bg-[#172236]">
              <MemoryStick className="h-5 w-5 text-[#38BDF8]" />
            </div>
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Primary RAM Usage</div>
              <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {primaryTel ? `${totalRamPct}%` : '—'}
              </div>
            </div>
          </div>
          <span className="font-mono text-[12px] text-[#A1A1AA] tabular-nums">
            {primaryTel ? `${Math.round(primaryTel.memoryFreeMb / 1024)} GB free` : '—'}
          </span>
        </div>

        <div className="dm-card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#22C55E]/20 bg-[#162920]">
              <HardDrive className="h-5 w-5 text-[#4ADE80]" />
            </div>
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Disk Free (/home)</div>
              <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {primaryTel ? `${Math.round(primaryTel.diskFreeMb / 1024)} GB` : '—'}
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#15803D] tabular-nums">
            {primaryTel ? `${primaryTel.diskUsagePercent}% used` : '—'}
          </span>
        </div>
      </div>

      {/* Detailed Server Cards */}
      {loading ? (
        <div className="dm-card h-64 animate-pulse" />
      ) : (
        <div className="space-y-5">
          {servers.map((srv) => {
            const t = srv.telemetryJson;
            const memUsedPct =
              t && t.memoryTotalMb > 0
                ? Math.round(((t.memoryTotalMb - t.memoryFreeMb) / t.memoryTotalMb) * 100)
                : 0;

            return (
              <section key={srv.id} className="dm-card overflow-hidden">
                {/* Node Top Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#26262B] px-6 py-5">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C2C32] bg-[#202024]">
                      <ServerIcon className="h-5 w-5 text-[#22D3EE]" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="font-display text-[18px] font-semibold text-[#F4F4F5]">
                          {srv.name}
                        </h2>
                        <StatusBadge status={srv.status} />
                        <span className="rounded-md border border-[#2C2C32] bg-[#141416] px-2 py-0.5 font-mono text-[11px] text-[#A1A1AA]">
                          broker:{srv.brokerMode ?? 'unix'}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[12px] text-[#71717A]">
                        {srv.hostname} · HestiaCP {srv.hestiaVersion ?? '—'} ·{' '}
                        {srv.osName ?? 'Linux'} · Synced {formatRelativeTime(srv.lastSyncedAt)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSync(srv.id)}
                    disabled={syncingId === srv.id}
                    className="dm-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-[13px]"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${syncingId === srv.id ? 'animate-spin text-[#22D3EE]' : ''}`}
                    />
                    {syncingId === srv.id ? 'Syncing...' : 'Sync Telemetry'}
                  </button>
                </div>

                {t ? (
                  <div className="grid grid-cols-1 divide-y divide-[#26262B] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                    {/* Col 1: Compute & Storage */}
                    <div className="space-y-4 p-6">
                      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F4F4F5]">
                        <Cpu className="h-4 w-4 text-[#22D3EE]" /> Compute & Storage
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-[#26262B] bg-[#141416] px-3.5 py-2.5 text-[13px]">
                        <span className="text-[#A1A1AA]">Load Avg ({t.cpuCores} cores)</span>
                        <span className="font-mono text-[12px] font-medium text-[#F4F4F5] tabular-nums">
                          {t.loadAvg1m} · {t.loadAvg5m} · {t.loadAvg15m}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[12px]">
                          <span className="text-[#A1A1AA]">Memory</span>
                          <span className="font-mono text-[#F4F4F5] tabular-nums">
                            {memUsedPct}% ({Math.round((t.memoryTotalMb - t.memoryFreeMb) / 1024)} /{' '}
                            {Math.round(t.memoryTotalMb / 1024)} GB)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#26262B]">
                          <div
                            className="h-full rounded-full bg-[#00B4EE]"
                            style={{ width: `${Math.min(100, memUsedPct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[12px]">
                          <span className="text-[#A1A1AA]">Disk (/home)</span>
                          <span className="font-mono text-[#F4F4F5] tabular-nums">
                            {t.diskUsagePercent}% ({Math.round(t.diskFreeMb / 1024)} GB free)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#26262B]">
                          <div
                            className={`h-full rounded-full ${
                              t.diskUsagePercent > 85 ? 'bg-[#F87171]' : 'bg-[#22C55E]'
                            }`}
                            style={{ width: `${Math.min(100, t.diskUsagePercent)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Col 2: Toolchains & Hestia Users */}
                    <div className="space-y-4 p-6">
                      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F4F4F5]">
                        <Terminal className="h-4 w-4 text-[#22D3EE]" /> Installed Toolchains
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {t.runtimes.phpVersions.map((v) => (
                          <span
                            key={v}
                            className="rounded-lg border border-[#2C2C32] bg-[#141416] px-2.5 py-1 font-mono text-[12px] text-[#F4F4F5]"
                          >
                            PHP {v}
                          </span>
                        ))}
                        {t.runtimes.nodeVersion && (
                          <span className="rounded-lg border border-[#2C2C32] bg-[#141416] px-2.5 py-1 font-mono text-[12px] text-[#4ADE80]">
                            Node {t.runtimes.nodeVersion}
                          </span>
                        )}
                        {t.runtimes.pnpmVersion && (
                          <span className="rounded-lg border border-[#2C2C32] bg-[#141416] px-2.5 py-1 font-mono text-[12px] text-[#22D3EE]">
                            pnpm {t.runtimes.pnpmVersion}
                          </span>
                        )}
                        {t.runtimes.composerVersion && (
                          <span className="rounded-lg border border-[#2C2C32] bg-[#141416] px-2.5 py-1 font-mono text-[12px] text-[#FBBF24]">
                            Composer
                          </span>
                        )}
                        {t.runtimes.pythonVersion && (
                          <span className="rounded-lg border border-[#2C2C32] bg-[#141416] px-2.5 py-1 font-mono text-[12px] text-[#A1A1AA]">
                            {t.runtimes.pythonVersion}
                          </span>
                        )}
                      </div>

                      <div className="pt-2">
                        <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[#A1A1AA]">
                          <Users className="h-3.5 w-3.5 text-[#71717A]" /> HestiaCP Accounts
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(srv.hestiaUsers ?? []).map((u) => (
                            <span
                              key={u}
                              className="rounded-full border border-[#2C2C32] bg-[#202024] px-2.5 py-0.5 font-mono text-[11px] text-[#D4D4D8]"
                            >
                              {u}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Col 3: Core System Services */}
                    <div className="space-y-4 p-6">
                      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F4F4F5]">
                        <CheckCircle2 className="h-4 w-4 text-[#22C55E]" /> Core Daemons
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {Object.entries(t.services).map(([svc, state]) => (
                          <div
                            key={svc}
                            className="flex items-center justify-between rounded-xl border border-[#26262B] bg-[#141416] px-3 py-2.5"
                          >
                            <span className="truncate font-mono text-[12px] text-[#D4D4D8]">
                              {svc}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                state === 'active'
                                  ? 'bg-[#DCFCE7] text-[#15803D]'
                                  : state === 'inactive'
                                    ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                    : 'bg-[#27272A] text-[#A1A1AA]'
                              }`}
                            >
                              {state}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-[13px] text-[#A1A1AA]">
                    Click &ldquo;Sync Telemetry&rdquo; to scan HestiaCP resources and installed
                    runtimes.
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
