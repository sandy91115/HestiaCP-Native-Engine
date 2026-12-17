import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { StackBadge, StatusBadge } from '../components/Badges';
import { LiveLogModal } from '../components/LiveLogModal';
import { apiFetch, formatDuration, formatRelativeTime, type DeploymentRow } from '../lib/api';

interface DeploymentsPageProps {
  onOpenProject: (projectId: string) => void;
}

export const DeploymentsPage: React.FC<DeploymentsPageProps> = ({ onOpenProject }) => {
  const [rows, setRows] = useState<DeploymentRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [activeLog, setActiveLog] = useState<{
    id: string;
    domain?: string;
    status: string;
  } | null>(null);

  const load = useCallback(async () => {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    setRows(await apiFetch<DeploymentRow[]>(`/deployments${qs}`));
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-sky-400 uppercase">
            Release Pipeline
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">Deployments</h1>
          <p className="mt-1 text-sm text-slate-400">
            Complete release audit history with real-time streaming SSE logs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-800 bg-[#0c1222] px-3 py-2 text-xs text-slate-200"
          >
            <option value="">All Statuses</option>
            <option value="RUNNING">Running</option>
            <option value="QUEUED">Queued</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
          </select>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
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
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3 text-right">Logs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                  No deployments match the selected filter.
                </td>
              </tr>
            ) : (
              rows.map((dep) => (
                <tr key={dep.id} className="hover:bg-slate-900/50">
                  <td className="px-4 py-3">
                    {dep.project ? (
                      <button
                        onClick={() => onOpenProject(dep.project!.id)}
                        className="font-semibold text-sky-400 hover:underline"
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
                  <td className="px-4 py-3 text-slate-400">{formatRelativeTime(dep.createdAt)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() =>
                        setActiveLog({
                          id: dep.id,
                          domain: dep.project?.domain,
                          status: dep.status,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                    >
                      <Terminal className="h-3 w-3 text-sky-400" /> Stream
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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
