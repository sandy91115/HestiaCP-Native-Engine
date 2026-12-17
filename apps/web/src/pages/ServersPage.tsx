import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, HardDrive, RefreshCw, Server as ServerIcon } from 'lucide-react';
import { StatusBadge } from '../components/Badges';
import { apiFetch, formatRelativeTime, type ServerRow } from '../lib/api';

export const ServersPage: React.FC = () => {
  const [servers, setServers] = useState<ServerRow[]>([]);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setServers(await apiFetch<ServerRow[]>('/servers'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load servers');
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

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold tracking-widest text-sky-400 uppercase">
          Infrastructure Fleet
        </p>
        <h1 className="mt-1 text-2xl font-bold text-white">HestiaCP Servers</h1>
        <p className="mt-1 text-sm text-slate-400">
          Cached server telemetry, detected runtimes, services, and HestiaCP domain inventory sync.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      <div className="space-y-4">
        {servers.map((srv) => {
          const t = srv.telemetryJson;
          const memUsedPct =
            t && t.memoryTotalMb > 0
              ? Math.round(((t.memoryTotalMb - t.memoryFreeMb) / t.memoryTotalMb) * 100)
              : 0;

          return (
            <div
              key={srv.id}
              className="rounded-xl border border-slate-800 bg-[#0c1222] p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500/10 ring-1 ring-sky-500/25">
                    <ServerIcon className="h-5 w-5 text-sky-400" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-base font-semibold text-white">{srv.name}</h2>
                      <StatusBadge status={srv.status} />
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                        broker:{srv.brokerMode ?? 'unix'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {srv.hostname} · HestiaCP {srv.hestiaVersion ?? '—'} · {srv.osName ?? 'Linux'}{' '}
                      · Last synced {formatRelativeTime(srv.lastSyncedAt)}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => handleSync(srv.id)}
                  disabled={syncingId === srv.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncingId === srv.id ? 'animate-spin text-sky-400' : ''}`}
                  />
                  {syncingId === srv.id ? 'Syncing...' : 'Sync Inventory & Telemetry'}
                </button>
              </div>

              {t ? (
                <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-3">
                  {/* Resources */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                      <Cpu className="h-3.5 w-3.5 text-sky-400" /> Resources
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <div className="mb-1 flex justify-between text-slate-400">
                          <span>CPU Load ({t.cpuCores} cores)</span>
                          <span className="font-mono text-slate-200">
                            {t.loadAvg1m} / {t.loadAvg5m} / {t.loadAvg15m}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-slate-400">
                          <span>Memory</span>
                          <span className="font-mono text-slate-200">
                            {t.memoryTotalMb - t.memoryFreeMb} / {t.memoryTotalMb} MB ({memUsedPct}
                            %)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full bg-sky-400"
                            style={{ width: `${Math.min(100, memUsedPct)}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <HardDrive className="h-3 w-3" /> Disk (/home)
                          </span>
                          <span className="font-mono text-slate-200">
                            {Math.round(t.diskFreeMb / 1024)} GB free ({t.diskUsagePercent}% used)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full ${t.diskUsagePercent > 85 ? 'bg-rose-400' : 'bg-emerald-400'}`}
                            style={{ width: `${Math.min(100, t.diskUsagePercent)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Runtimes */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-300">Detected Runtimes</div>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {t.runtimes.phpVersions.map((v) => (
                        <span
                          key={v}
                          className="rounded border border-purple-500/25 bg-purple-500/10 px-2 py-0.5 text-purple-300"
                        >
                          PHP {v}
                        </span>
                      ))}
                      {t.runtimes.nodeVersion && (
                        <span className="rounded border border-lime-500/25 bg-lime-500/10 px-2 py-0.5 text-lime-300">
                          Node {t.runtimes.nodeVersion}
                        </span>
                      )}
                      {t.runtimes.pnpmVersion && (
                        <span className="rounded border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                          pnpm {t.runtimes.pnpmVersion}
                        </span>
                      )}
                      {t.runtimes.composerVersion && (
                        <span className="rounded border border-orange-500/25 bg-orange-500/10 px-2 py-0.5 text-orange-300">
                          Composer
                        </span>
                      )}
                      {t.runtimes.pythonVersion && (
                        <span className="rounded border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-sky-300">
                          {t.runtimes.pythonVersion}
                        </span>
                      )}
                    </div>
                    <div className="pt-1 text-xs text-slate-400">
                      Hestia Users:{' '}
                      <span className="font-mono text-slate-200">
                        {(srv.hestiaUsers ?? []).join(', ') || '—'}
                      </span>
                    </div>
                  </div>

                  {/* Services */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-300">Core Services</div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {Object.entries(t.services).map(([svc, state]) => (
                        <div
                          key={svc}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5"
                        >
                          <span className="font-mono text-slate-300">{svc}</span>
                          <span
                            className={
                              state === 'active'
                                ? 'text-emerald-400'
                                : state === 'inactive'
                                  ? 'text-rose-400'
                                  : 'text-slate-500'
                            }
                          >
                            ● {state}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-400">
                  Click "Sync Inventory & Telemetry" to scan HestiaCP runtimes and domains.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
