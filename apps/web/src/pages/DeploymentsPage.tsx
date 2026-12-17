import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, Rocket, Search } from 'lucide-react';
import { DeploymentTable } from '../components/DeploymentTable';
import { LiveLogModal } from '../components/LiveLogModal';
import { apiFetch, formatDuration, type DeploymentRow } from '../lib/api';

interface DeploymentsPageProps {
  onOpenProject: (projectId: string) => void;
}

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'RUNNING', label: 'Running' },
  { value: 'QUEUED', label: 'Queued' },
  { value: 'FAILED', label: 'Failed' },
];

export const DeploymentsPage: React.FC<DeploymentsPageProps> = ({ onOpenProject }) => {
  const [rows, setRows] = useState<DeploymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [query, setQuery] = useState('');
  const [activeLog, setActiveLog] = useState<{
    id: string;
    domain?: string;
    status: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      setRows(await apiFetch<DeploymentRow[]>(`/deployments${qs}`));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.project?.domain.toLowerCase().includes(q) ?? false) ||
        (r.commitSha?.toLowerCase().includes(q) ?? false) ||
        r.branch.toLowerCase().includes(q),
    );
  }, [rows, query]);

  const stats = useMemo(() => {
    const total = rows.length;
    const ok = rows.filter((r) => r.status === 'SUCCESS').length;
    const execs = rows.map((r) => r.executionMs).filter((n): n is number => typeof n === 'number');
    const avgMs =
      execs.length > 0 ? Math.round(execs.reduce((a, b) => a + b, 0) / execs.length) : null;
    const rate = total > 0 ? Math.round((ok / total) * 100) : 100;
    return { total, rate, avgMs };
  }, [rows]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-[#F4F4F5]">
            Deployments
          </h1>
          <p className="mt-1 text-[14px] text-[#A1A1AA]">
            Complete production release history, build durations, and live SSE terminal streams.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          className="dm-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-[13px]"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-[#22D3EE]' : ''}`} />
          Refresh
        </button>
      </div>

      {/* 3 Compact Release KPIs */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="dm-card flex items-center gap-3.5 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#22D3EE]/20 bg-[#162730]">
            <Rocket className="h-5 w-5 text-[#22D3EE]" />
          </div>
          <div>
            <div className="text-[12px] text-[#A1A1AA]">Total Deployments</div>
            <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
              {stats.total}
            </div>
          </div>
        </div>

        <div className="dm-card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#22C55E]/20 bg-[#162920]">
              <CheckCircle2 className="h-5 w-5 text-[#4ADE80]" />
            </div>
            <div>
              <div className="text-[12px] text-[#A1A1AA]">Success Rate</div>
              <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {stats.rate}%
              </div>
            </div>
          </div>
          <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#15803D]">
            Healthy
          </span>
        </div>

        <div className="dm-card flex items-center gap-3.5 p-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#F87171]/20 bg-[#2A1B1D]">
            <Clock className="h-5 w-5 text-[#F87171]" />
          </div>
          <div>
            <div className="text-[12px] text-[#A1A1AA]">Avg Execution Time</div>
            <div className="mt-0.5 font-display text-[24px] leading-none font-bold text-[#F4F4F5] tabular-nums">
              {formatDuration(stats.avgMs)}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar: Segmented Status Pills + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[#26262B] bg-[#141416] p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setStatusFilter(t.value)}
              className={`rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                statusFilter === t.value
                  ? 'bg-[#26262B] text-[#F4F4F5]'
                  : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
          <input
            id="deployments-search"
            name="deploymentSearch"
            aria-label="Filter deployments by domain or commit"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by domain or commit..."
            className="dm-input w-full py-2 pr-3 pl-10 text-[13px]"
          />
        </div>
      </div>

      <DeploymentTable
        title="Release History"
        showViewAll={false}
        loading={loading}
        deployments={filtered}
        onOpenProject={onOpenProject}
        onOpenLogs={(dep) =>
          setActiveLog({ id: dep.id, domain: dep.project?.domain, status: dep.status })
        }
      />

      {activeLog && (
        <LiveLogModal
          deploymentId={activeLog.id}
          domain={activeLog.domain}
          initialStatus={activeLog.status}
          onClose={() => {
            setActiveLog(null);
            void load();
          }}
        />
      )}
    </div>
  );
};
