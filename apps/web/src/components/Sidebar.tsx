import React from 'react';
import { FolderGit2, HelpCircle, LayoutDashboard, Rocket, Server, Settings, X } from 'lucide-react';

export type NavTab = 'dashboard' | 'servers' | 'projects' | 'deployments' | 'settings';

export interface SidebarCounts {
  domains: number;
  deployments: number;
  servers: number;
}

interface SidebarProps {
  activeTab: NavTab;
  systemHealthOk: boolean;
  counts: SidebarCounts;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate: (tab: NavTab) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  systemHealthOk,
  counts,
  mobileOpen,
  onCloseMobile,
  onNavigate,
}) => {
  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'servers', label: 'Servers', icon: Server, count: counts.servers },
    { id: 'projects', label: 'Domains', icon: FolderGit2, count: counts.domains },
    { id: 'deployments', label: 'Deployments', icon: Rocket, count: counts.deployments },
  ];

  const content = (
    <div className="flex h-full w-60 flex-col border-r border-[#222226] bg-[#141416]">
      {/* Brand Lockup — clean illuminated spotlight emblem */}
      <div className="flex h-[76px] items-center justify-between px-5">
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[#2C2C32] bg-gradient-to-b from-[#2E2E34] to-[#17171A]">
            <span className="h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_16px_4px_rgba(255,255,255,0.45)]" />
          </div>
          <span className="font-display text-[19px] font-bold tracking-tight text-[#F4F4F5]">
            DeployManager
          </span>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#222226] hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Main Navigation */}
      <nav aria-label="Main navigation" className="flex-1 space-y-1.5 px-3 pt-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
                active
                  ? 'border border-[#2E2E34] bg-[#202024] text-[#F4F4F5]'
                  : 'border border-transparent text-[#9CA3AF] hover:bg-[#1B1B1F] hover:text-[#F4F4F5]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#F4F4F5]' : 'text-[#71717A]'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.count !== undefined && item.count > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                    active ? 'bg-[#2C2C32] text-[#F4F4F5]' : 'text-[#71717A]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Utility Links (matching clean Help / Settings footer) */}
      <div className="space-y-1 border-t border-[#222226] px-3 py-4">
        <button
          type="button"
          onClick={() => {
            onNavigate('servers');
            onCloseMobile();
          }}
          className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[14px] font-medium text-[#9CA3AF] transition-colors hover:bg-[#1B1B1F] hover:text-[#F4F4F5]"
        >
          <span className="flex items-center gap-3">
            <HelpCircle className="h-[18px] w-[18px] text-[#71717A]" />
            <span>System Status</span>
          </span>
          <span
            title={systemHealthOk ? 'All services healthy' : 'System degraded'}
            className={`h-2 w-2 rounded-full ${systemHealthOk ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'}`}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            onNavigate('settings');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
            activeTab === 'settings'
              ? 'border border-[#2E2E34] bg-[#202024] text-[#F4F4F5]'
              : 'border border-transparent text-[#9CA3AF] hover:bg-[#1B1B1F] hover:text-[#F4F4F5]'
          }`}
        >
          <Settings
            className={`h-[18px] w-[18px] ${activeTab === 'settings' ? 'text-[#F4F4F5]' : 'text-[#71717A]'}`}
          />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen shrink-0 lg:block">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75" onClick={onCloseMobile} aria-hidden="true" />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
