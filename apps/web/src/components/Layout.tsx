import React from 'react';
import {
  Activity,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Rocket,
  Server,
  Settings,
} from 'lucide-react';
import type { SessionUser } from '../lib/api';

export type NavTab = 'dashboard' | 'servers' | 'projects' | 'deployments' | 'settings';

interface LayoutProps {
  user: SessionUser;
  activeTab: NavTab;
  githubOrg?: string | null;
  onNavigate: (tab: NavTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'servers', label: 'Servers', icon: Server },
  { id: 'projects', label: 'Domains & Projects', icon: FolderGit2 },
  { id: 'deployments', label: 'Deployments', icon: Rocket },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({
  user,
  activeTab,
  githubOrg,
  onNavigate,
  onLogout,
  children,
}) => {
  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0b101d]">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 ring-1 ring-sky-400/30">
            <Rocket className="h-4 w-4 text-sky-400" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">DeployManager</div>
            <div className="text-[10px] font-medium tracking-widest text-slate-400 uppercase">
              HestiaCP Control Plane
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          <div className="px-3 pb-2 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Workspace
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-4">
          <div className="mb-3 flex items-center gap-2 text-xs text-slate-400">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            <span>HestiaCP Native Engine</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">{user.name}</div>
              <div className="truncate text-[11px] text-slate-400">{user.role}</div>
            </div>
            <button
              onClick={onLogout}
              title="Sign out"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-800/80 bg-slate-950/90 px-6 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Workspace</span>
            <span>/</span>
            <span className="font-medium text-slate-200 capitalize">{activeTab}</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate('settings')}
              className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white"
            >
              {githubOrg ? `GitHub · ${githubOrg}` : 'Configure GitHub App'}
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {user.role}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">{children}</main>
      </div>
    </div>
  );
};
