import React, { useState, useEffect } from 'react';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { api } from './api/client';
import { Tunnel } from './types';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LoginPage } from './pages/LoginPage';
import { Dashboard } from './pages/Dashboard';
import { TunnelsPage } from './pages/TunnelsPage';
import { TunnelDetail } from './pages/TunnelDetail';
import { NewTunnelWizard } from './pages/NewTunnelWizard';
import { PairPage } from './pages/PairPage';
import { ForwardsPage } from './pages/ForwardsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ErrorBoundary } from './components/ErrorBoundary';

const AppContent: React.FC = () => {
  const { t } = useLanguage();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [selectedTunnel, setSelectedTunnel] = useState<Tunnel | null>(null);
  const [wizardPreset, setWizardPreset] = useState<{ method?: string; direction?: string; remoteIP?: string; role?: string } | null>(null);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        await api.me();
        setAuthenticated(true);
      } catch {
        setAuthenticated(false);
      }
    };

    checkAuth();

    const handleUnauthorized = () => {
      setAuthenticated(false);
    };
    window.addEventListener('zb_unauthorized', handleUnauthorized);
    return () => window.removeEventListener('zb_unauthorized', handleUnauthorized);
  }, []);

  const handleLogout = async () => {
    await api.logout();
    setAuthenticated(false);
  };

  if (authenticated === null) {
    return (
      <div className="min-h-screen bg-dark-bg flex items-center justify-center text-slate-400 text-sm">
        در حال بارگذاری سامانه...
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage onLoginSuccess={() => setAuthenticated(true)} />;
  }

  const getPageTitle = () => {
    if (selectedTunnel) return `${t.tunnelName}: ${selectedTunnel.name}`;
    switch (activeTab) {
      case 'dashboard':
        return t.dashboard;
      case 'tunnels':
        return t.tunnels;
      case 'new-tunnel':
        return t.newTunnel;
      case 'pair':
        return t.pair;
      case 'forwards':
        return t.forwards;
      case 'diagnostics':
        return t.diagnostics;
      case 'settings':
        return t.settings;
      default:
        return t.dashboard;
    }
  };

  return (
    <div className="flex min-h-screen bg-dark-bg">
      <Sidebar
        activeTab={selectedTunnel ? 'tunnels' : activeTab}
        setActiveTab={(tab) => {
          setSelectedTunnel(null);
          setActiveTab(tab);
        }}
        onLogout={handleLogout}
      />

      <main className="flex-1 flex flex-col min-w-0">
        <Header title={getPageTitle()} />

        <div className="flex-1 p-6 max-w-7xl w-full mx-auto">
          {selectedTunnel ? (
            <TunnelDetail
              tunnel={selectedTunnel}
              onBack={() => setSelectedTunnel(null)}
              onRefresh={() => setSelectedTunnel(null)}
            />
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <Dashboard
                  onSelectTunnel={(tun) => setSelectedTunnel(tun)}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}
              {activeTab === 'tunnels' && (
                <TunnelsPage
                  onSelectTunnel={(tun) => setSelectedTunnel(tun)}
                  onNavigate={(tab) => setActiveTab(tab)}
                />
              )}
              {activeTab === 'new-tunnel' && (
                <NewTunnelWizard
                  preset={wizardPreset}
                  onComplete={() => {
                    setWizardPreset(null);
                    setActiveTab('tunnels');
                  }}
                  onCancel={() => {
                    setWizardPreset(null);
                    setActiveTab('tunnels');
                  }}
                />
              )}
              {activeTab === 'pair' && (
                <PairPage onSuccess={() => setActiveTab('tunnels')} />
              )}
              {activeTab === 'forwards' && <ForwardsPage />}
              {activeTab === 'diagnostics' && (
                <DiagnosticsPage
                  onSelectForTunnel={(method, direction, remoteIP, role) => {
                    setWizardPreset({ method, direction, remoteIP, role });
                    setActiveTab('new-tunnel');
                  }}
                />
              )}
              {activeTab === 'settings' && <SettingsPage />}
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <AppContent />
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
