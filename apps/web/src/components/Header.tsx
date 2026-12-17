import React, { useEffect } from 'react';
import { Bell, ChevronsUpDown, GitBranch, LogOut, Menu, Search, Settings } from 'lucide-react';
import { formatRelativeTime, type DeploymentRow, type SessionUser } from '../lib/api';
import { StatusBadge } from './Badges';
import { DropdownMenu } from './DropdownMenu';
import type { NavTab } from './Sidebar';

interface HeaderProps {
  user: SessionUser;
  activeTab: NavTab;
  breadcrumbDetail?: string | null;
  githubOrg?: string | null;
  recentNotifications: DeploymentRow[];
  onOpenCommandPalette: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenProject: (projectId: string) => void;
  onLogout: () => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning,';
  if (h < 18) return 'Good Afternoon,';
  return 'Good Evening,';
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export const Header: React.FC<HeaderProps> = ({
  user,
  breadcrumbDetail,
  githubOrg,
  recentNotifications,
  onOpenCommandPalette,
  onOpenMobileMenu,
  onNavigate,
  onOpenProject,
  onLogout,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')
      ) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault();
          onOpenCommandPalette();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenCommandPalette]);

  const hasFailures = recentNotifications.some((d) => d.status === 'FAILED');

  return (
    <header className="sticky top-0 z-30 flex h-[76px] items-center justify-between gap-4 border-b border-[#222226] bg-[#141416]/95 px-5 backdrop-blur-sm sm:px-7">
      {/* Left: Mobile Trigger + Personal Greeting */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="rounded-xl border border-[#2A2A30] bg-[#1E1E22] p-2 text-[#A1A1AA] hover:text-white lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <div className="text-[12px] font-medium text-[#A1A1AA]">
            {breadcrumbDetail ? 'Project Workspace' : getGreeting()}
          </div>
          <div className="truncate font-display text-[17px] font-bold tracking-tight text-[#F4F4F5]">
            {breadcrumbDetail ?? user.name}
          </div>
        </div>
      </div>

      {/* Center: Wide Matte Search Bar (opens Ctrl+K Command Palette) */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        className="hidden h-11 w-full max-w-md items-center justify-between rounded-xl border border-[#2A2A30] bg-[#1C1C20] px-4 text-[13px] text-[#71717A] transition-colors hover:border-[#3A3A42] hover:text-[#A1A1AA] md:flex"
      >
        <span className="inline-flex items-center gap-2.5">
          <Search className="h-4 w-4 text-[#A1A1AA]" />
          <span>Search anything...</span>
        </span>
        <kbd className="font-mono text-[11px] font-medium text-[#A1A1AA]">Ctrl + K</kbd>
      </button>

      {/* Right: Icon Buttons (GitHub + Notifications) + Profile Switcher */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          title={githubOrg ? `GitHub App · ${githubOrg}` : 'Configure GitHub App'}
          className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#2A2A30] bg-[#1C1C20] text-[#D4D4D8] transition-colors hover:bg-[#26262B] hover:text-white"
        >
          <GitBranch className="h-4 w-4" />
          {githubOrg && (
            <span className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
          )}
        </button>

        {/* Notifications Bell Dropdown */}
        <DropdownMenu
          align="right"
          widthClass="w-80"
          trigger={() => (
            <div
              title="Recent deployment notifications"
              className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#2A2A30] bg-[#1C1C20] text-[#D4D4D8] transition-colors hover:bg-[#26262B] hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {recentNotifications.length > 0 && (
                <span
                  className={`absolute top-2 right-2 h-2 w-2 rounded-full ${
                    hasFailures ? 'bg-[#F87171]' : 'bg-[#F87171]'
                  }`}
                />
              )}
            </div>
          )}
        >
          {(close) => (
            <div>
              <div className="flex items-center justify-between border-b border-[#26262B] px-4 py-2.5">
                <span className="text-[12px] font-semibold text-[#F4F4F5]">Recent Activity</span>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onNavigate('deployments');
                  }}
                  className="text-[11px] font-medium text-[#38BDF8] hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="max-h-72 divide-y divide-[#26262B] overflow-y-auto">
                {recentNotifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[12px] text-[#71717A]">
                    No recent deployment events.
                  </div>
                ) : (
                  recentNotifications.slice(0, 6).map((dep) => (
                    <button
                      key={dep.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        close();
                        if (dep.project) onOpenProject(dep.project.id);
                      }}
                      className="flex w-full items-start justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-[#222226]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[#F4F4F5]">
                          {dep.project?.domain ?? 'Unknown domain'}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                          {dep.trigger.toLowerCase()} · {formatRelativeTime(dep.createdAt)}
                        </div>
                      </div>
                      <StatusBadge status={dep.status} />
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </DropdownMenu>

        {/* User Profile Pill */}
        <DropdownMenu
          align="right"
          widthClass="w-56"
          trigger={() => (
            <div className="flex cursor-pointer items-center gap-3 rounded-xl py-1 pl-1 pr-2 transition-colors hover:bg-[#1E1E22]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#34343B] bg-gradient-to-br from-[#2E2E36] to-[#1D1D22] font-display text-[13px] font-bold text-white">
                {getInitials(user.name)}
              </div>
              <div className="hidden text-left sm:block">
                <div className="text-[13px] font-semibold leading-tight text-[#F4F4F5]">
                  {user.name}
                </div>
                <div className="text-[11px] text-[#71717A] capitalize">
                  {user.role.toLowerCase()}
                </div>
              </div>
              <ChevronsUpDown className="hidden h-4 w-4 text-[#71717A] sm:block" />
            </div>
          )}
        >
          {(close) => (
            <div className="px-1">
              <div className="border-b border-[#26262B] px-3 py-2">
                <div className="truncate text-[13px] font-medium text-[#F4F4F5]">{user.name}</div>
                <div className="truncate font-mono text-[11px] text-[#71717A]">{user.email}</div>
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onNavigate('settings');
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-[#A1A1AA] hover:bg-[#222226] hover:text-white"
              >
                <Settings className="h-4 w-4" /> Settings & RBAC
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onLogout();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-[#F87171] hover:bg-[#EF4444]/10"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          )}
        </DropdownMenu>
      </div>
    </header>
  );
};
