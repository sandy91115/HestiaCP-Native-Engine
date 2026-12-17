import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { DeploymentRow, ServerRow } from '../lib/api';

interface PerformanceGaugesProps {
  deployments: DeploymentRow[];
  primaryServer?: ServerRow;
}

export const PerformanceGauges: React.FC<PerformanceGaugesProps> = ({
  deployments,
  primaryServer,
}) => {
  // 1. Release Reliability (live success rate from real deployments)
  const total = deployments.length;
  const succeeded = deployments.filter((d) => d.status === 'SUCCESS').length;
  const failed = deployments.filter((d) => d.status === 'FAILED').length;
  const reliabilityPct = total > 0 ? Number(((succeeded / total) * 100).toFixed(1)) : 100;

  // Semi-circle arc geometry (radius 76, center 100,104)
  const r = 76;
  const semiCircumference = Math.PI * r;
  const filledLen = (Math.min(100, Math.max(0, reliabilityPct)) / 100) * semiCircumference;

  // 2. VPS Resource Load (live memory & disk from HestiaCP server telemetry)
  const t = primaryServer?.telemetryJson;
  const memPct =
    t && t.memoryTotalMb > 0
      ? Math.round(((t.memoryTotalMb - t.memoryFreeMb) / t.memoryTotalMb) * 100)
      : 0;
  const diskPct = t?.diskUsagePercent ?? 0;
  const freeDiskGb = t ? Math.round(t.diskFreeMb / 1024) : 0;

  // Needle angle: 0% -> -90deg (far left), 50% -> 0deg (straight up), 100% -> +90deg (far right)
  const needleAngle = -90 + (Math.min(100, Math.max(0, memPct)) / 100) * 180;

  // 5 graduated speedometer arc segments along the 180-degree top semi-circle
  const segmentColors = ['#183948', '#155068', '#0E7490', '#0284C7', '#00B4EE'];
  const segArc = (startDeg: number, endDeg: number) => {
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const cx = 100;
    const cy = 104;
    const x1 = cx + r * Math.cos(rad(startDeg));
    const y1 = cy + r * Math.sin(rad(startDeg));
    const x2 = cx + r * Math.cos(rad(endDeg));
    const y2 = cy + r * Math.sin(rad(endDeg));
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      {/* Left Gauge: Thick Semi-Circle Arc (matching Today Performance) */}
      <section className="dm-card flex flex-col justify-between p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
            Release Reliability
          </h3>
          <MoreHorizontal className="h-5 w-5 text-[#71717A]" />
        </div>

        <div className="relative mx-auto my-2 flex w-full max-w-[230px] flex-col items-center">
          <svg viewBox="0 0 200 120" className="w-full overflow-visible">
            {/* Background semi-circle track */}
            <path
              d={`M ${100 - r} 104 A ${r} ${r} 0 0 1 ${100 + r} 104`}
              fill="none"
              stroke="#2C2C32"
              strokeWidth="18"
              strokeLinecap="butt"
            />
            {/* Active cyan arc */}
            <path
              d={`M ${100 - r} 104 A ${r} ${r} 0 0 1 ${100 + r} 104`}
              fill="none"
              stroke="#00B4EE"
              strokeWidth="18"
              strokeDasharray={`${filledLen.toFixed(1)} ${semiCircumference.toFixed(1)}`}
              strokeLinecap="butt"
            />
          </svg>

          <div className=" -mt-12 flex items-center gap-2">
            <span className="font-display text-[26px] leading-none font-bold text-[#F4F4F5] tabular-nums">
              {reliabilityPct}%
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                failed === 0 ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FEE2E2] text-[#B91C1C]'
              }`}
            >
              {failed === 0 ? '0 failed' : `${failed} failed`}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[#71717A]">
            {total} total release{total === 1 ? '' : 's'} tracked
          </div>
        </div>

        <p className="mt-3 text-center text-[13px] text-[#A1A1AA]">
          Your production deployment reliability
        </p>
      </section>

      {/* Right Gauge: Segmented Speedometer Dial with Needle (matching Presence) */}
      <section className="dm-card flex flex-col justify-between p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
            VPS Resource Load
          </h3>
          <MoreHorizontal className="h-5 w-5 text-[#71717A]" />
        </div>

        <div className="relative mx-auto my-2 flex w-full max-w-[230px] flex-col items-center">
          <svg viewBox="0 0 200 120" className="w-full overflow-visible">
            {/* 5 segmented arcs from 180deg (left) to 360deg (right) */}
            {segmentColors.map((color, idx) => {
              const segSize = 180 / 5;
              const gap = 2.5;
              const start = 180 + idx * segSize + (idx === 0 ? 0 : gap / 2);
              const end = 180 + (idx + 1) * segSize - (idx === 4 ? 0 : gap / 2);
              return (
                <path
                  key={color}
                  d={segArc(start, end)}
                  fill="none"
                  stroke={color}
                  strokeWidth="18"
                />
              );
            })}

            {/* Tapered metallic needle rotated to live VPS memory % */}
            <g transform={`translate(100 104) rotate(${needleAngle.toFixed(1)})`}>
              <polygon points="-4,0 0,-64 4,0" fill="#E4E4E7" />
              <circle cx="0" cy="0" r="8" fill="#19191C" stroke="#D4D4D8" strokeWidth="3.5" />
            </g>
          </svg>
        </div>

        <p className="mt-3 text-center text-[13px] text-[#A1A1AA] tabular-nums">
          {t
            ? `RAM ${memPct}% · Disk ${diskPct}% (${freeDiskGb} GB free)`
            : 'Sync server to view live VPS telemetry'}
        </p>
      </section>
    </div>
  );
};
