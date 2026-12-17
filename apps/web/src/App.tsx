import React, { useCallback, useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { Layout, type NavTab, type SidebarCounts } from './components/Layout';
import { LiveLogModal } from './components/LiveLogModal';
import { NewDeploymentModal } from './components/NewDeploymentModal';
import { ToastStack, type ToastMessage } from './components/Toast';
import {
  apiFetch,
  setCsrfToken,
  type DeploymentRow,
  type ProjectRow,
  type SessionResponse,
  type SessionUser,
} from './lib/api';
import { DashboardPage } from './pages/DashboardPage';
import { DeploymentsPage } from './pages/DeploymentsPage';
import { LoginPage } from './pages/LoginPage';
import { ProjectDetailPage } from './pages/ProjectDetailPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ServersPage } from './pages/ServersPage';
import { SettingsPage } from './pages/SettingsPage';

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedDomainLabel, setSelectedDomainLabel] = useState<string | null>(null);
  const [githubOrg, setGithubOrg] = useState<string | null>(null);
  const [systemHealthOk, setSystemHealthOk] = useState(true);
  const [openCreateModalNonce, setOpenCreateModalNonce] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [globalNewDeployOpen, setGlobalNewDeployOpen] = useState(false);
  const [globalLog, setGlobalLog] = useState<{
    id: string;
    domain?: string;
    status: string;
  } | null>(null);
  const [cachedProjects, setCachedProjects] = useState<ProjectRow[]>([]);
  const [recentNotifications, setRecentNotifications] = useState<DeploymentRow[]>([]);
  const [sidebarCounts, setSidebarCounts] = useState<SidebarCounts>({
    domains: 0,
    deployments: 0,
    servers: 0,
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadWorkspaceStatus = useCallback(async () => {
    try {
      const [gh, health] = await Promise.all([
        apiFetch<{ connected: boolean; orgName?: string }>('/github/status'),
        apiFetch<{ status: string }>('/health'),
      ]);
      setGithubOrg(gh.connected ? (gh.orgName ?? 'Connected') : null);
      setSystemHealthOk(health.status === 'ok');
    } catch {
      setSystemHealthOk(false);
    }
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const res = await apiFetch<SessionResponse>('/auth/session');
      setNeedsSetup(res.needsSetup);
      if (res.authenticated && res.user) {
        if (res.csrfToken) setCsrfToken(res.csrfToken);
        setUser(res.user);
        void loadWorkspaceStatus();
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [loadWorkspaceStatus]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setSelectedProjectId(null);
      setSelectedDomainLabel(null);
    }
  };

  const handleSyncAppState = useCallback(
    (payload: {
      recentDeployments: DeploymentRow[];
      projects: ProjectRow[];
      serverCount: number;
    }) => {
      setRecentNotifications(payload.recentDeployments);
      setCachedProjects(payload.projects);
      setSidebarCounts({
        domains: payload.projects.length,
        deployments: payload.recentDeployments.length,
        servers: payload.serverCount,
      });
    },
    [],
  );

  if (loading) {
    return (
      <div className="bg-[#0E0E10] flex min-h-screen items-center justify-center text-[13px] text-[#A1A1AA]">
        Loading DeployManager...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        needsSetup={needsSetup}
        onAuthenticated={(u) => {
          setUser(u);
          setNeedsSetup(false);
          void loadWorkspaceStatus();
        }}
      />
    );
  }

  const canCreate = user.role === 'ADMIN' || user.role === 'OPERATOR';
  const canDeploy = user.role !== 'VIEWER';

  const navigateTab = (tab: NavTab) => {
    setSelectedProjectId(null);
    setSelectedDomainLabel(null);
    setActiveTab(tab);
  };

  const openProject = (projectId: string, domainLabel?: string) => {
    setActiveTab('projects');
    setSelectedProjectId(projectId);
    setSelectedDomainLabel(domainLabel ?? null);
  };

  const handleQuickCreateProject = () => {
    setSelectedProjectId(null);
    setSelectedDomainLabel(null);
    setActiveTab('projects');
    setOpenCreateModalNonce((n) => n + 1);
  };

  return (
    <>
      <Layout
        user={user}
        activeTab={activeTab}
        breadcrumbDetail={selectedDomainLabel}
        githubOrg={githubOrg}
        systemHealthOk={systemHealthOk}
        sidebarCounts={sidebarCounts}
        recentNotifications={recentNotifications}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onNavigate={navigateTab}
        onOpenProject={(id) => openProject(id)}
        onLogout={handleLogout}
      >
        {selectedProjectId ? (
          <ProjectDetailPage
            projectId={selectedProjectId}
            user={user}
            onDomainLoaded={(domain) => setSelectedDomainLabel(domain)}
            onBack={() => {
              setSelectedProjectId(null);
              setSelectedDomainLabel(null);
            }}
          />
        ) : activeTab === 'dashboard' ? (
          <DashboardPage
            canDeploy={canDeploy}
            canCreate={canCreate}
            githubOrg={githubOrg}
            systemOk={systemHealthOk}
            onNotify={pushToast}
            onOpenProject={openProject}
            onQuickCreateProject={handleQuickCreateProject}
            onNavigateTab={navigateTab}
            onSyncAppState={handleSyncAppState}
          />
        ) : activeTab === 'servers' ? (
          <ServersPage />
        ) : activeTab === 'projects' ? (
          <ProjectsPage
            user={user}
            openCreateNonce={openCreateModalNonce}
            onOpenProject={openProject}
          />
        ) : activeTab === 'deployments' ? (
          <DeploymentsPage onOpenProject={(id) => openProject(id)} />
        ) : (
          <SettingsPage user={user} onGitHubChanged={() => void loadWorkspaceStatus()} />
        )}
      </Layout>

      <CommandPalette
        open={paletteOpen}
        projects={cachedProjects}
        canCreate={canCreate}
        canDeploy={canDeploy}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigateTab}
        onOpenProject={openProject}
        onTriggerNewDeploy={() => setGlobalNewDeployOpen(true)}
        onCreateProject={handleQuickCreateProject}
      />

      {globalNewDeployOpen && (
        <NewDeploymentModal
          onClose={() => setGlobalNewDeployOpen(false)}
          onCreateProjectInstead={() => {
            setGlobalNewDeployOpen(false);
            handleQuickCreateProject();
          }}
          onQueued={(dep, domain) => {
            setGlobalNewDeployOpen(false);
            pushToast('success', `Queued deployment for ${domain}.`);
            setGlobalLog({ id: dep.id, domain, status: dep.status });
          }}
        />
      )}

      {globalLog && (
        <LiveLogModal
          deploymentId={globalLog.id}
          domain={globalLog.domain}
          initialStatus={globalLog.status}
          onClose={() => setGlobalLog(null)}
        />
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
};
