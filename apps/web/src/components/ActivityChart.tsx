import React, { useMemo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { DeploymentRow } from '../lib/api';

interface ActivityChartProps {
  deployments: DeploymentRow[];
}

interface DayBucket {
  key: string;
  label: string;
  fullLabel: string;
  success: number;
  failed: number;
}

/**
 * Generates a smooth monotonic-feeling cubic Bezier SVG path through (x, y) points.
 */
function buildSmoothSplinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;

  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const ActivityChart: React.FC<ActivityChartProps> = ({ deployments }) => {
  const buckets = useMemo<DayBucket[]>(() => {
    const days: DayBucket[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString(undefined, { weekday: 'short' });
      const fullLabel = d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      days.push({ key, label, fullLabel, success: 0, failed: 0 });
    }

    const byKey = new Map(days.map((b) => [b.key, b]));
    for (const dep of deployments) {
      const dt = new Date(dep.createdAt);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const bucket = byKey.get(key);
      if (!bucket) continue;
      if (dep.status === 'FAILED') bucket.failed += 1;
      else bucket.success += 1;
    }

    return days;
  }, [deployments]);

  const [hoveredIdx, setHoveredIdx] = useState<number>(6);

  const rawMax = Math.max(...buckets.map((b) => Math.max(b.success, b.failed)), 1);
  const yMax = Math.max(4, Math.ceil(rawMax / 2) * 2);
  const yTicks = [
    0,
    Math.round(yMax * 0.25),
    Math.round(yMax * 0.5),
    Math.round(yMax * 0.75),
    yMax,
  ];

  const left = 36;
  const right = 540;
  const top = 18;
  const bottom = 176;
  const stepX = (right - left) / (buckets.length - 1);

  const successPts = buckets.map((b, i) => ({
    x: left + i * stepX,
    y: bottom - (b.success / yMax) * (bottom - top),
  }));

  const failedPts = buckets.map((b, i) => ({
    x: left + i * stepX,
    y: bottom - (b.failed / yMax) * (bottom - top),
  }));

  const successLine = buildSmoothSplinePath(successPts);
  const successArea = `${successLine} L ${right} ${bottom} L ${left} ${bottom} Z`;

  const failedLine = buildSmoothSplinePath(failedPts);
  const failedArea = `${failedLine} L ${right} ${bottom} L ${left} ${bottom} Z`;

  const safeIdx = Math.min(buckets.length - 1, Math.max(0, hoveredIdx));
  const activeBucket = buckets[safeIdx]!;
  const activeSuccessPt = successPts[safeIdx]!;
  const activeFailedPt = failedPts[safeIdx]!;

  // Position tooltip neatly left or right of active point so it never clips
  const tooltipOnLeft = safeIdx >= 4;

  return (
    <section className="dm-card p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="font-display text-[17px] font-semibold text-[#F4F4F5]">
            Deployment Velocity
          </h2>
        </div>
        <span className="text-[#71717A]" aria-hidden="true">
          <MoreHorizontal className="h-5 w-5" />
        </span>
      </div>

      <div className="relative">
        <svg
          viewBox="0 0 560 206"
          className="h-[220px] w-full overflow-visible"
          role="img"
          aria-label="7-day deployment velocity spline chart"
        >
          <defs>
            <linearGradient id="splineCyanFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="splineCoralFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F87171" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#F87171" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal gridlines + Y-axis labels */}
          {yTicks.map((tick) => {
            const y = bottom - (tick / yMax) * (bottom - top);
            return (
              <g key={tick}>
                <line
                  x1={left}
                  x2={right}
                  y1={y}
                  y2={y}
                  stroke="#26262B"
                  strokeWidth="1"
                  opacity="0.7"
                />
                <text
                  x={left - 12}
                  y={y + 4}
                  textAnchor="end"
                  fill="#71717A"
                  fontSize="11"
                  fontFamily="Inter, sans-serif"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Smooth Filled Wave Areas */}
          <path d={successArea} fill="url(#splineCyanFill)" />
          <path d={failedArea} fill="url(#splineCoralFill)" />

          {/* Smooth Wave Curves */}
          <path d={successLine} fill="none" stroke="#22D3EE" strokeWidth="2.2" />
          <path d={failedLine} fill="none" stroke="#F87171" strokeWidth="2" />

          {/* Active vertical dashed guide */}
          <line
            x1={activeSuccessPt.x}
            x2={activeSuccessPt.x}
            y1={top}
            y2={bottom}
            stroke="#52525B"
            strokeDasharray="3 3"
            strokeWidth="1"
          />

          {/* Active curve dots */}
          <circle
            cx={activeSuccessPt.x}
            cy={activeSuccessPt.y}
            r="4.5"
            fill="#22D3EE"
            stroke="#F4F4F5"
            strokeWidth="2"
          />
          <circle
            cx={activeFailedPt.x}
            cy={activeFailedPt.y}
            r="4.5"
            fill="#F87171"
            stroke="#F4F4F5"
            strokeWidth="2"
          />

          {/* Interactive hit targets & X-axis labels */}
          {buckets.map((b, i) => {
            const x = left + i * stepX;
            return (
              <g key={b.key} onMouseEnter={() => setHoveredIdx(i)} className="cursor-pointer">
                <rect
                  x={x - stepX / 2}
                  y={top}
                  width={stepX}
                  height={bottom - top + 28}
                  fill="transparent"
                />
                <text
                  x={x}
                  y={bottom + 24}
                  textAnchor="middle"
                  fill={safeIdx === i ? '#F4F4F5' : '#71717A'}
                  fontSize="11"
                  fontWeight={safeIdx === i ? 600 : 400}
                  fontFamily="Inter, sans-serif"
                >
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Floating Obsidian Tooltip Card (matching reference) */}
        <div
          className={`pointer-events-none absolute top-4 rounded-xl border border-[#2E2E34] bg-[#141416]/95 px-3.5 py-2.5 shadow-xl ${
            tooltipOnLeft ? 'right-12' : 'left-20'
          }`}
        >
          <div className="mb-1.5 text-[11px] font-semibold text-[#F4F4F5]">
            {activeBucket.fullLabel}
          </div>
          <div className="space-y-1 text-[11px]">
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
                <span className="h-2 w-2 rounded-full bg-[#22D3EE]" />
                Successful
              </span>
              <span className="font-mono font-semibold text-[#F4F4F5] tabular-nums">
                {activeBucket.success}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
                <span className="h-2 w-2 rounded-full bg-[#F87171]" />
                Failed
              </span>
              <span className="font-mono font-semibold text-[#F4F4F5] tabular-nums">
                {activeBucket.failed}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
