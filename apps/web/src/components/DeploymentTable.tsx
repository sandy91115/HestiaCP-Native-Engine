import React from 'react';
import { ArrowRight, Terminal } from 'lucide-react';
import { formatDuration, formatRelativeTime, type DeploymentRow } from '../lib/api';
import { StackBadge, StatusBadge } from './Badges';

interface DeploymentTableProps {
  deployments: DeploymentRow[];
  loading?: boolean;
  title?: string;
  showViewAll?: boolean;
  onViewAll?: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenLogs: (deployment: DeploymentRow) => void;
}

export const DeploymentTable: React.FC<DeploymentTableProps> = ({
  deployments,
  loading = false,
  title = 'Recent Deployments',
  showViewAll = true,
  onViewAll,
  onOpenProject,
  onOpenLogs,
}) => {
  return (
    <section className="dm-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[#26262B] px-5 py-4">
        <h2 className="font-display text-[18px] font-semibold tracking-tight text-[#F4F4F5]">
          {title}
        </h2>
        {showViewAll && onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#22D3EE] transition-colors hover:text-[#F4F4F5]"
          >
            View All
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left">
          <thead>
            <tr className="border-b border-[#26262B] bg-[#141416] text-[11px] font-semibold tracking-wider text-[#71717A] uppercase">
              <th className="px-5 py-3">Domain</th>
              <th className="px-4 py-3">Stack</th>
              <th className="px-4 py-3">Trigger</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Commit</th>
              <th className="px-4 py-3">Wait / Execution</th>
              <th className="px-4 py-3">Queued At</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#26262B]/80 text-[14px]">
            {loading ? (
              [1, 2, 3, 4].map((i) => (
                <tr key={i}>
                  <td colSpan={8} className="px-5 py-3.5">
                    <div className="h-4 w-full animate-pulse rounded bg-[#222226]" />
                  </td>
                </tr>
              ))
            ) : deployments.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-5 py-12 text-center">
                  <div className="text-[14px] font-medium text-[#A1A1AA]">
                    No deployments recorded yet
                  </div>
                  <div className="mt-1 text-[13px] text-[#71717A]">
                    Connect a domain to a Git repository and run a deployment to populate this
                    table.
                  </div>
                </td>
              </tr>
            ) : (
              deployments.map((dep) => (
                <tr key={dep.id} className="transition-colors hover:bg-[#222226]">
                  <td className="px-5 py-3.5">
                    {dep.project ? (
                      <button
                        type="button"
                        onClick={() => onOpenProject(dep.project!.id)}
                        className="font-medium text-[#22D3EE] hover:underline"
                      >
                        {dep.project.domain}
                      </button>
                    ) : (
                      <span className="text-[#71717A]">—</span>
                    )}
                    {dep.errorSummary && (
                      <p
                        title={dep.errorSummary}
                        className="mt-0.5 max-w-[240px] truncate font-mono text-[11px] text-[#F87171]"
                      >
                        {dep.errorSummary}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    {dep.project ? <StackBadge stack={dep.project.stackType} /> : '—'}
                  </td>
                  <td className="px-4 py-3.5 text-[13px] text-[#A1A1AA] capitalize">
                    {dep.trigger.toLowerCase()}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={dep.status} />
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[12px] font-medium text-[#F4F4F5]">
                    {dep.commitSha ? dep.commitSha.slice(0, 8) : dep.branch}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-[12px] font-medium text-[#A1A1AA] tabular-nums">
                    {formatDuration(dep.queueWaitMs)} / {formatDuration(dep.executionMs)}
                  </td>
                  <td className="px-4 py-3.5 text-[13px] text-[#A1A1AA] tabular-nums">
                    {formatRelativeTime(dep.queuedAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      title="Open live deployment log stream"
                      onClick={() => onOpenLogs(dep)}
                      className="dm-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px]"
                    >
                      <Terminal className="h-3.5 w-3.5 text-[#22D3EE]" />
                      Logs
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
