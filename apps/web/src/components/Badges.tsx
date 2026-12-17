import React from 'react';

const STATUS_STYLES: Record<string, string> = {
  SUCCESS: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  ONLINE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  FAILED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  OFFLINE: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  RUNNING: 'bg-sky-500/15 text-sky-300 border-sky-500/30 animate-pulse',
  DEPLOYING: 'bg-sky-500/15 text-sky-300 border-sky-500/30 animate-pulse',
  SYNCING: 'bg-sky-500/15 text-sky-300 border-sky-500/30 animate-pulse',
  QUEUED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  DEGRADED: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  ROLLED_BACK: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  READY: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  SUSPENDED: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  CANCELLED: 'bg-slate-500/15 text-slate-400 border-slate-600/30',
};

const STACK_STYLES: Record<string, string> = {
  NESTJS: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
  NODE_APP: 'bg-lime-500/10 text-lime-300 border-lime-500/25',
  NEXT_SSR: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
  NEXT_STATIC: 'bg-indigo-500/10 text-indigo-200 border-indigo-500/25',
  REACT_VITE: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  LARAVEL: 'bg-orange-500/10 text-orange-300 border-orange-500/25',
  PHP: 'bg-purple-500/10 text-purple-300 border-purple-500/25',
  STATIC_HTML: 'bg-slate-500/10 text-slate-300 border-slate-500/25',
  CUSTOM: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/25',
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const key = status.toUpperCase();
  const cls = STATUS_STYLES[key] ?? 'bg-slate-500/15 text-slate-300 border-slate-500/30';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${cls}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {key.replace('_', ' ')}
    </span>
  );
};

export const StackBadge: React.FC<{ stack: string }> = ({ stack }) => {
  const key = stack.toUpperCase();
  const cls = STACK_STYLES[key] ?? 'bg-slate-500/10 text-slate-300 border-slate-500/25';
  const labels: Record<string, string> = {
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
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${cls}`}
    >
      {labels[key] ?? key}
    </span>
  );
};
