import React from 'react';

/**
 * High-contrast pastel pill badges inspired by clean obsidian SaaS dashboards:
 * bright mint / ice-blue / soft-coral pills pop effortlessly against matte #19191C cards.
 */
const STATUS_STYLES: Record<string, string> = {
  SUCCESS: 'bg-[#DCFCE7] text-[#15803D]',
  ACTIVE: 'bg-[#DCFCE7] text-[#15803D]',
  ONLINE: 'bg-[#DCFCE7] text-[#15803D]',
  FAILED: 'bg-[#FEE2E2] text-[#B91C1C]',
  OFFLINE: 'bg-[#FEE2E2] text-[#B91C1C]',
  RUNNING: 'bg-[#DBEAFE] text-[#1D4ED8]',
  DEPLOYING: 'bg-[#DBEAFE] text-[#1D4ED8]',
  SYNCING: 'bg-[#DBEAFE] text-[#1D4ED8]',
  QUEUED: 'bg-[#FEF3C7] text-[#B45309]',
  DEGRADED: 'bg-[#FEF3C7] text-[#B45309]',
  ROLLED_BACK: 'bg-[#E0E7FF] text-[#4338CA]',
  READY: 'bg-[#27272A] text-[#D4D4D8]',
  SUSPENDED: 'bg-[#FFEDD5] text-[#C2410C]',
  CANCELLED: 'bg-[#27272A] text-[#A1A1AA]',
};

const STATUS_LABELS: Record<string, string> = {
  SUCCESS: 'Success',
  ACTIVE: 'Live',
  ONLINE: 'Online',
  FAILED: 'Failed',
  OFFLINE: 'Offline',
  RUNNING: 'Running',
  DEPLOYING: 'Deploying',
  SYNCING: 'Syncing',
  QUEUED: 'Queued',
  DEGRADED: 'Degraded',
  ROLLED_BACK: 'Rolled back',
  READY: 'Ready',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
};

const STACK_LABELS: Record<string, string> = {
  STATIC_HTML: 'HTML / JS',
  REACT_VITE: 'React / Vite',
  NEXT_STATIC: 'Next Static',
  NEXT_SSR: 'Next.js SSR',
  NODE_APP: 'Node.js / TS',
  NESTJS: 'NestJS',
  PHP: 'PHP',
  LARAVEL: 'Laravel',
  CUSTOM: 'Custom',
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const key = status.toUpperCase();
  const cls = STATUS_STYLES[key] ?? 'bg-[#27272A] text-[#D4D4D8]';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${cls}`}
    >
      {STATUS_LABELS[key] ?? key.replace('_', ' ')}
    </span>
  );
};

export const StackBadge: React.FC<{ stack: string }> = ({ stack }) => {
  const key = stack.toUpperCase();
  return (
    <span className="inline-flex items-center rounded-md border border-[#2C2C32] bg-[#222226] px-2 py-0.5 font-mono text-[11px] font-medium text-[#D4D4D8]">
      {STACK_LABELS[key] ?? key}
    </span>
  );
};
