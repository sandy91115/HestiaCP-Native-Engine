import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, Terminal } from 'lucide-react';
import { StackBadge, StatusBadge } from '../components/Badges';
import { LiveLogModal } from '../components/LiveLogModal';
import {
  apiFetch,
  formatDuration,
  formatRelativeTime,
  type DeploymentRow,
  type ServerRow,
} from '../lib/api';

interface DashboardSummary {
  kpis: {
    totalDomains: number;
    connected: number;
    autoDeployOn: number;
    needsAttention: number;
  };
  capacity: {
    running: number;
    queued: number;
    maxConcurrency: number;
    slotsAvailable: number;
  };
  recentDeployments: DeploymentRow[];
  servers: ServerRow[];
}

interface DashboardPageProps {
  onOpenProject: (projectId: string) => void;
  onNavigateTab: (tab: 'projects' | 'deployments' | 'servers') => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onOpenProject, onNavigateTab }) => {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeLog, setActiveLog] = useState<{
    id: string;
    domain?: string;
    status: string;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      setError(null);
      const res = await apiFetch<DashboardSummary>('/dashboard/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    const timer = setInterval(() => void loadSummary(), 15_000);
    return () => clearInterval(timer);
  }, [loadSummary]);

  const handleSyncPrimary = async () => {
    const primary = data?.servers[0];
    if (!primary) return;
    setSyncing(true);
    try {
      await apiFetch(`/servers/${primary.id}/sync`, { method: 'POST' });
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-800" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-900" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-sky-400 uppercase">
            Deployment Workspace
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Instant cached HestiaCP inventory, worker capacity, and live deployments.
          </p>
        </div>

        <button
          onClick={handleSyncPrimary}
          disabled={syncing || !data?.servers[0]}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-sky-400' : ''}`} />
          {syncing ? 'Syncing HestiaCP...' : 'Sync Server Inventory'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Capacity Strip — cleanly full-width ABOVE KPI cards (no grid misalignment) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-2.5 text-xs text-slate-300">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                <strong className="text-sky-400">{data.capacity.running}</strong> running
              </span>
              <span className="text-slate-600">·</span>
              <span>
                <strong className="text-amber-300">{data.capacity.queued}</strong> queued
              </span>
              <span className="text-slate-600">·</span>
              <span>
                <strong className="text-emerald-400">{data.capacity.slotsAvailable}</strong> of{' '}
                {data.capacity.maxConcurrency} worker slots available
              </span>
            </div>
            <button
              onClick={() => onNavigateTab('servers')}
              className="text-sky-400 hover:text-sky-300"
            >
              {data.servers.length} server(s) connected →
            </button>
          </div>

          {/* 4-Column KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
              <div className="text-xs font-medium text-slate-400">Total Domains</div>
              <div className="mt-2 text-3xl font-bold text-white">{data.kpis.totalDomains}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
              <div className="text-xs font-medium text-slate-400">Git Connected</div>
              <div className="mt-2 text-3xl font-bold text-sky-400">{data.kpis.connected}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
              <div className="text-xs font-medium text-slate-400">Auto Deploy ON</div>
              <div className="mt-2 text-3xl font-bold text-emerald-400">
                {data.kpis.autoDeployOn}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0c1222] p-5">
              <div className="text-xs font-medium text-slate-400">Needs Attention</div>
              <div
                className={`mt-2 text-3xl font-bold ${data.kpis.needsAttention > 0 ? 'text-rose-400' : 'text-slate-200'}`}
              >
                {data.kpis.needsAttention}
              </div>
            </div>
          </div>

          {/* Recent Deployments Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Recent Deployments</h2>
              <button
                onClick={() => onNavigateTab('deployments')}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                View all <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0c1222]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                    <th className="px-4 py-3">Domain</th>
                    <th className="px-4 py-3">Stack</th>
                    <th className="px-4 py-3">Trigger</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Commit</th>
                    <th className="px-4 py-3">Wait / Exec</th>
                    <th className="px-4 py-3">Queued</th>
                    <th className="px-4 py-3 text-right">Logs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.recentDeployments.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                        No deployments yet. Connect a domain & Git repository to trigger your first
                        zero-downtime deploy.
                      </td>
                    </tr>
                  ) : (
                    data.recentDeployments.map((dep) => (
                      <tr key={dep.id} className="hover:bg-slate-900/50">
                        <td className="px-4 py-3">
                          {dep.project ? (
                            <button
                              onClick={() => onOpenProject(dep.project!.id)}
                              className="font-medium text-sky-400 hover:underline"
                            >
                              {dep.project.domain}
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {dep.project ? <StackBadge stack={dep.project.stackType} /> : '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-300 lowercase">{dep.trigger}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={dep.status} />
                          {dep.errorSummary && (
                            <p className="mt-1 max-w-xs truncate text-[11px] text-rose-400">
                              {dep.errorSummary}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">
                          {dep.commitSha ? dep.commitSha.slice(0, 8) : dep.branch}
                        </td>
                        <td className="px-4 py-3 text-slate-400">
                          {formatDuration(dep.queueWaitMs)} / {formatDuration(dep.executionMs)}
                        </td>
                        <td className="px-4 py-3 text-slate-400">
                          {formatRelativeTime(dep.queuedAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() =>
                              setActiveLog({
                                id: dep.id,
                                domain: dep.project?.domain,
                                status: dep.status,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                          >
                            <Terminal className="h-3 w-3 text-sky-400" />
                            Logs
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="pt-2">
              <button
                onClick={() => onNavigateTab('projects')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                Manage domains & projects <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}

      {activeLog && (
        <LiveLogModal
          deploymentId={activeLog.id}
          domain={activeLog.domain}
          initialStatus={activeLog.status}
          onClose={() => {
            setActiveLog(null);
            void loadSummary();
          }}
        />
      )}
    </div>
  );
};
