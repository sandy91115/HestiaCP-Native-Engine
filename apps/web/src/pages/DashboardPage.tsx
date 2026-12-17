import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, Lock, MoreHorizontal, Plus, RefreshCw, Rocket, Terminal, X } from 'lucide-react';
import { ActivityChart } from '../components/ActivityChart';
import { StackBadge, StatusBadge } from '../components/Badges';
import { KpiCards, type DashboardKpis } from '../components/KpiCards';
import { LiveLogModal } from '../components/LiveLogModal';
import { NewDeploymentModal } from '../components/NewDeploymentModal';
import { PerformanceGauges } from '../components/PerformanceGauges';
import {
  apiFetch,
  formatDuration,
  type DeploymentRow,
  type ProjectRow,
  type ServerRow,
} from '../lib/api';

interface DashboardSummary {
  kpis: DashboardKpis;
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
  canDeploy: boolean;
  canCreate: boolean;
  githubOrg?: string | null;
  systemOk: boolean;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenProject: (projectId: string, domain?: string) => void;
  onQuickCreateProject: () => void;
  onNavigateTab: (tab: 'projects' | 'deployments' | 'servers' | 'settings') => void;
  onSyncAppState: (payload: {
    recentDeployments: DeploymentRow[];
    projects: ProjectRow[];
    serverCount: number;
  }) => void;
}

function getStackAvatarLabel(stack: string): { text: string; bg: string } {
  const map: Record<string, { text: string; bg: string }> = {
    NESTJS: { text: 'NJ', bg: 'bg-[#2A1B1D] text-[#F87171]' },
    NODE_APP: { text: 'JS', bg: 'bg-[#172B23] text-[#4ADE80]' },
    NEXT_SSR: { text: 'NX', bg: 'bg-[#192638] text-[#38BDF8]' },
    NEXT_STATIC: { text: 'NX', bg: 'bg-[#192638] text-[#38BDF8]' },
    REACT_VITE: { text: 'RV', bg: 'bg-[#162730] text-[#22D3EE]' },
    LARAVEL: { text: 'LV', bg: 'bg-[#2C2017] text-[#FB923C]' },
    PHP: { text: 'PH', bg: 'bg-[#231F33] text-[#C084FC]' },
    STATIC_HTML: { text: 'HT', bg: 'bg-[#26262B] text-[#D4D4D8]' },
  };
  return map[stack] ?? { text: 'DP', bg: 'bg-[#26262B] text-[#D4D4D8]' };
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  canDeploy,
  canCreate,
  onNotify,
  onOpenProject,
  onQuickCreateProject,
  onNavigateTab,
  onSyncAppState,
}) => {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activityDeployments, setActivityDeployments] = useState<DeploymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(true);
  const [showNewDeploy, setShowNewDeploy] = useState(false);
  const [activeLog, setActiveLog] = useState<{
    id: string;
    domain?: string;
    status: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [sum, history, projectList] = await Promise.all([
        apiFetch<DashboardSummary>('/dashboard/summary'),
        apiFetch<DeploymentRow[]>('/deployments'),
        apiFetch<ProjectRow[]>('/projects'),
      ]);
      setSummary(sum);
      setActivityDeployments(history);
      setProjects(projectList);
      onSyncAppState({
        recentDeployments: sum.recentDeployments,
        projects: projectList,
        serverCount: sum.servers.length,
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  }, [onNotify, onSyncAppState]);

  useEffect(() => {
    void loadData();
    const timer = setInterval(() => void loadData(), 15_000);
    return () => clearInterval(timer);
  }, [loadData]);

  const handleSyncPrimary = async () => {
    const primary = summary?.servers[0];
    if (!primary) return;
    setSyncing(true);
    try {
      await apiFetch(`/servers/${primary.id}/sync`, { method: 'POST' });
      onNotify('success', `Synchronized HestiaCP inventory from ${primary.hostname}.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Server sync failed');
    } finally {
      setSyncing(false);
    }
  };

  // Group recent deployments by formatted date (matching reference's clean date-grouped feed)
  const groupedDeployments = useMemo(() => {
    const groups: Array<{ dateLabel: string; items: DeploymentRow[] }> = [];
    const byDate = new Map<string, DeploymentRow[]>();
    for (const dep of (summary?.recentDeployments ?? []).slice(0, 6)) {
      const d = new Date(dep.queuedAt);
      const label = d.toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      if (!byDate.has(label)) {
        const arr: DeploymentRow[] = [];
        byDate.set(label, arr);
        groups.push({ dateLabel: label, items: arr });
      }
      byDate.get(label)!.push(dep);
    }
    return groups;
  }, [summary?.recentDeployments]);

  const primaryServer = summary?.servers[0];

  return (
    <div className="space-y-5">
      {/* Top Full-Width Hero Action Banner (matching Metploy announcement banner) */}
      {bannerVisible && (
        <section className="dm-card flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="font-display text-[19px] font-bold tracking-tight text-[#F4F4F5]">
              Zero-Downtime HestiaCP Deployment Engine
            </h1>
            <p className="text-[13px] leading-relaxed text-[#A1A1AA]">
              <span className="font-mono text-[12px] text-[#F4F4F5]">
                {summary?.capacity.running ?? 0} running
              </span>{' '}
              ·{' '}
              <span className="font-mono text-[12px] text-[#F4F4F5]">
                {summary?.capacity.queued ?? 0} queued
              </span>{' '}
              ·{' '}
              <span className="font-mono text-[12px] text-[#22C55E]">
                {summary?.capacity.slotsAvailable ?? 2}/{summary?.capacity.maxConcurrency ?? 2}{' '}
                worker slots ready
              </span>{' '}
              across {summary?.servers.length ?? 1} connected HestiaCP node. Push to GitHub or
              trigger an instant release with automatic health verification.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleSyncPrimary}
              disabled={syncing || !primaryServer}
              title="Sync HestiaCP server inventory"
              className="dm-btn-secondary inline-flex items-center gap-2 px-3.5 py-2.5 text-[13px]"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin text-[#22D3EE]' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync VPS'}</span>
            </button>

            {canDeploy && (
              <button
                type="button"
                onClick={() => setShowNewDeploy(true)}
                className="dm-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-[13px]"
              >
                <Rocket className="h-4 w-4" />
                New Deployment
              </button>
            )}

            <button
              type="button"
              onClick={() => setBannerVisible(false)}
              aria-label="Dismiss banner"
              className="rounded-lg p-1.5 text-[#71717A] transition-colors hover:bg-[#26262B] hover:text-[#F4F4F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Main 12-Col Asymmetric Grid (Left 7 cols: KPIs + Spline Chart + Gauges | Right 5 cols: Deployments Feed + Domains Table) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols) */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <KpiCards
            loading={loading && !summary}
            kpis={
              summary?.kpis ?? {
                totalDomains: 0,
                connected: 0,
                autoDeployOn: 0,
                needsAttention: 0,
              }
            }
            onSelectDomains={() => onNavigateTab('projects')}
            onSelectDeployments={() => onNavigateTab('deployments')}
          />

          <ActivityChart deployments={activityDeployments} />

          <PerformanceGauges deployments={activityDeployments} primaryServer={primaryServer} />
        </div>

        {/* RIGHT COLUMN (5 cols) */}
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {/* Top Right Card: Date-Grouped Recent Deployments (matching Schedule Interviews) */}
          <section className="dm-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
                Recent Deployments
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('deployments')}
                title="View all deployments"
                className="text-[12px] font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </div>

            {loading && !summary ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-[#222226]" />
                ))}
              </div>
            ) : groupedDeployments.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#71717A]">
                No deployments yet. Click &ldquo;New Deployment&rdquo; to launch your first build.
              </div>
            ) : (
              <div className="space-y-5">
                {groupedDeployments.map((group) => (
                  <div key={group.dateLabel}>
                    <div className="mb-2.5 text-[12px] font-medium text-[#71717A]">
                      {group.dateLabel}
                    </div>
                    <div className="divide-y divide-[#26262B]">
                      {group.items.map((dep) => {
                        const stackInfo = getStackAvatarLabel(dep.project?.stackType ?? '');
                        const timeStr = new Date(dep.queuedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <div
                            key={dep.id}
                            onClick={() =>
                              setActiveLog({
                                id: dep.id,
                                domain: dep.project?.domain,
                                status: dep.status,
                              })
                            }
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveLog({
                                  id: dep.id,
                                  domain: dep.project?.domain,
                                  status: dep.status,
                                });
                              }
                            }}
                            className="group flex cursor-pointer items-center justify-between gap-3 py-3 transition-colors first:pt-1 last:pb-1 hover:bg-[#1F1F24] sm:-mx-2 sm:rounded-xl sm:px-2"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-[12px] font-bold ${stackInfo.bg}`}
                              >
                                {stackInfo.text}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-[14px] font-semibold text-[#F4F4F5] group-hover:text-[#22D3EE]">
                                  {dep.project?.domain ?? 'Unknown domain'}
                                </div>
                                <div className="truncate font-mono text-[11px] text-[#71717A]">
                                  {dep.commitSha ? dep.commitSha.slice(0, 7) : dep.branch} ·{' '}
                                  {dep.trigger.toLowerCase()} · {formatDuration(dep.executionMs)}
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              <span className="hidden font-mono text-[12px] text-[#A1A1AA] sm:inline tabular-nums">
                                {timeStr}
                              </span>
                              <StatusBadge status={dep.status} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-[#26262B] pt-3.5 text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-[#71717A]">
                <Terminal className="h-3.5 w-3.5" /> Click any row to stream SSE logs
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('deployments')}
                className="font-medium text-[#22D3EE] hover:underline"
              >
                View all
              </button>
            </div>
          </section>

          {/* Bottom Right Card: Clean Minimal Domains Table (matching Upcoming Holidays) */}
          <section className="dm-card p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
                Hosted Domains & Stacks
              </h2>
              <div className="flex items-center gap-2">
                {canCreate && (
                  <button
                    type="button"
                    onClick={onQuickCreateProject}
                    className="dm-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[12px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateTab('projects')}
                  title="Manage all domains"
                  className="text-[#71717A] hover:text-[#F4F4F5]"
                >
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#26262B] text-[12px] font-medium text-[#71717A]">
                    <th className="pb-3 font-medium">Domain</th>
                    <th className="px-2 pb-3 font-medium">Stack</th>
                    <th className="pb-3 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#26262B] text-[13px]">
                  {projects.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-[#71717A]">
                        No HestiaCP domains synced yet.
                      </td>
                    </tr>
                  ) : (
                    projects.slice(0, 6).map((p) => (
                      <tr
                        key={p.id}
                        onClick={() => onOpenProject(p.id, p.domain)}
                        className="cursor-pointer transition-colors hover:bg-[#1F1F24]"
                      >
                        <td className="py-3 pr-2">
                          <div className="flex items-center gap-2">
                            {p.sslEnabled ? (
                              <Lock className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" />
                            ) : (
                              <Globe className="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                            )}
                            <span className="truncate font-medium text-[#F4F4F5]">{p.domain}</span>
                          </div>
                        </td>
                        <td className="px-2 py-3">
                          <StackBadge stack={p.stackType} />
                        </td>
                        <td className="py-3 text-right">
                          <StatusBadge status={p.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      {showNewDeploy && (
        <NewDeploymentModal
          onClose={() => setShowNewDeploy(false)}
          onCreateProjectInstead={() => {
            setShowNewDeploy(false);
            onQuickCreateProject();
          }}
          onQueued={(dep, domain) => {
            setShowNewDeploy(false);
            onNotify('success', `Queued deployment for ${domain}.`);
            setActiveLog({ id: dep.id, domain, status: dep.status });
            void loadData();
          }}
        />
      )}

      {activeLog && (
        <LiveLogModal
          deploymentId={activeLog.id}
          domain={activeLog.domain}
          initialStatus={activeLog.status}
          onClose={() => {
            setActiveLog(null);
            void loadData();
          }}
        />
      )}
    </div>
  );
};
