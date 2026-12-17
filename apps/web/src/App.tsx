import React, { useCallback, useEffect, useState } from 'react';
import { Layout, type NavTab } from './components/Layout';
import { apiFetch, setCsrfToken, type SessionResponse, type SessionUser } from './lib/api';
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
  const [githubOrg, setGithubOrg] = useState<string | null>(null);

  const loadGitHubStatus = useCallback(async () => {
    try {
      const gh = await apiFetch<{ connected: boolean; orgName?: string }>('/github/status');
      setGithubOrg(gh.connected ? (gh.orgName ?? 'Connected') : null);
    } catch {
      setGithubOrg(null);
    }
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const res = await apiFetch<SessionResponse>('/auth/session');
      setNeedsSetup(res.needsSetup);
      if (res.authenticated && res.user) {
        if (res.csrfToken) setCsrfToken(res.csrfToken);
        setUser(res.user);
        void loadGitHubStatus();
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [loadGitHubStatus]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setSelectedProjectId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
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
          void loadGitHubStatus();
        }}
      />
    );
  }

  const navigateTab = (tab: NavTab) => {
    setSelectedProjectId(null);
    setActiveTab(tab);
  };

  const openProject = (projectId: string) => {
    setActiveTab('projects');
    setSelectedProjectId(projectId);
  };

  return (
    <Layout
      user={user}
      activeTab={activeTab}
      githubOrg={githubOrg}
      onNavigate={navigateTab}
      onLogout={handleLogout}
    >
      {selectedProjectId ? (
        <ProjectDetailPage
          projectId={selectedProjectId}
          user={user}
          onBack={() => setSelectedProjectId(null)}
        />
      ) : activeTab === 'dashboard' ? (
        <DashboardPage onOpenProject={openProject} onNavigateTab={navigateTab} />
      ) : activeTab === 'servers' ? (
        <ServersPage />
      ) : activeTab === 'projects' ? (
        <ProjectsPage user={user} onOpenProject={openProject} />
      ) : activeTab === 'deployments' ? (
        <DeploymentsPage onOpenProject={openProject} />
      ) : (
        <SettingsPage user={user} onGitHubChanged={() => void loadGitHubStatus()} />
      )}
    </Layout>
  );
};
