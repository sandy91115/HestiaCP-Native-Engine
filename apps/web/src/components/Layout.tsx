import React, { useState } from 'react';
import type { DeploymentRow, SessionUser } from '../lib/api';
import { Header } from './Header';
import { Sidebar, type NavTab, type SidebarCounts } from './Sidebar';

export type { NavTab, SidebarCounts };

interface LayoutProps {
  user: SessionUser;
  activeTab: NavTab;
  breadcrumbDetail?: string | null;
  githubOrg?: string | null;
  systemHealthOk: boolean;
  sidebarCounts: SidebarCounts;
  recentNotifications: DeploymentRow[];
  onOpenCommandPalette: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenProject: (projectId: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  activeTab,
  breadcrumbDetail,
  githubOrg,
  systemHealthOk,
  sidebarCounts,
  recentNotifications,
  onOpenCommandPalette,
  onNavigate,
  onOpenProject,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-[#0E0E10] text-[#F4F4F5]">
      <Sidebar
        activeTab={activeTab}
        systemHealthOk={systemHealthOk}
        counts={sidebarCounts}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onNavigate={onNavigate}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          user={user}
          activeTab={activeTab}
          breadcrumbDetail={breadcrumbDetail}
          githubOrg={githubOrg}
          recentNotifications={recentNotifications}
          onOpenCommandPalette={onOpenCommandPalette}
          onOpenMobileMenu={() => setMobileOpen(true)}
          onNavigate={onNavigate}
          onOpenProject={onOpenProject}
          onLogout={onLogout}
        />

        <main className="mx-auto w-full max-w-[1520px] flex-1 px-5 py-6 sm:px-7">{children}</main>
      </div>
    </div>
  );
};
