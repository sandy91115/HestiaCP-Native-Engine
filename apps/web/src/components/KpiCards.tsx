import React from 'react';
import { Globe, MoreHorizontal, Zap } from 'lucide-react';

export interface DashboardKpis {
  totalDomains: number;
  connected: number;
  autoDeployOn: number;
  needsAttention: number;
}

interface KpiCardsProps {
  kpis: DashboardKpis;
  loading?: boolean;
  onSelectDomains: () => void;
  onSelectDeployments: () => void;
}

export const KpiCards: React.FC<KpiCardsProps> = ({
  kpis,
  loading = false,
  onSelectDomains,
  onSelectDeployments,
}) => {
  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {[1, 2].map((i) => (
          <div key={i} className="dm-card h-[132px] animate-pulse p-6" />
        ))}
      </div>
    );
  }

  const connectedPct =
    kpis.totalDomains > 0 ? Math.round((kpis.connected / kpis.totalDomains) * 100) : 0;

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      {/* Card 1: Hosted Domains (Cyan icon tile + high-contrast pastel mint pill) */}
      <button
        type="button"
        onClick={onSelectDomains}
        className="dm-card-interactive flex flex-col justify-between p-6 text-left"
      >
        <div className="flex items-center justify-between">
          <span className="font-display text-[16px] font-semibold text-[#F4F4F5]">
            Hosted Domains
          </span>
          <MoreHorizontal className="h-5 w-5 text-[#71717A]" />
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/20 bg-[#162730]">
              <Globe className="h-5 w-5 text-[#22D3EE]" />
            </div>
            <div>
              <div className="font-display text-[28px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {kpis.totalDomains}
              </div>
              <div className="mt-1.5 text-[12px] text-[#71717A]">
                Git connected: <span className="text-[#A1A1AA]">{kpis.connected}</span>
              </div>
            </div>
          </div>

          <span className="rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[11px] font-bold text-[#15803D] tabular-nums">
            {connectedPct}% Git
          </span>
        </div>
      </button>

      {/* Card 2: Auto-Deploy Active (Coral icon tile + bright mint/rose status pill) */}
      <button
        type="button"
        onClick={onSelectDeployments}
        className="dm-card-interactive flex flex-col justify-between p-6 text-left"
      >
        <div className="flex items-center justify-between">
          <span className="font-display text-[16px] font-semibold text-[#F4F4F5]">
            Auto Deploy Active
          </span>
          <MoreHorizontal className="h-5 w-5 text-[#71717A]" />
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#F87171]/20 bg-[#2A1B1D]">
              <Zap className="h-5 w-5 text-[#F87171]" />
            </div>
            <div>
              <div className="font-display text-[28px] leading-none font-bold text-[#F4F4F5] tabular-nums">
                {kpis.autoDeployOn}
              </div>
              <div className="mt-1.5 text-[12px] text-[#71717A]">
                Needs attention: <span className="text-[#A1A1AA]">{kpis.needsAttention}</span>
              </div>
            </div>
          </div>

          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ${
              kpis.needsAttention === 0
                ? 'bg-[#DCFCE7] text-[#15803D]'
                : 'bg-[#FEE2E2] text-[#B91C1C]'
            }`}
          >
            {kpis.needsAttention === 0 ? '100% OK' : `${kpis.needsAttention} Alert`}
          </span>
        </div>
      </button>
    </div>
  );
};
