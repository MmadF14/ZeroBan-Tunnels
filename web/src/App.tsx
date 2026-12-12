import React, { useState, useEffect, useCallback } from 'react';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { api } from './api/client';
import { Tunnel, TunnelHealth, Forward } from './types';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { CommandPalette } from './components/CommandPalette';
import { LoginPage } from './pages/LoginPage';
import { Dashboard } from './pages/Dashboard';
import { TunnelsPage } from './pages/TunnelsPage';
import { TunnelDetail } from './pages/TunnelDetail';
import { NewTunnelWizard } from './pages/NewTunnelWizard';
import { PairPage } from './pages/PairPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShieldCheck } from 'lucide-react';
import { buildRoutePath, parseRouteFromLocation } from './utils/routing';

const AppContent: React.FC = () => {
  const { t, lang } = useLanguage();
  const initialRoute = typeof window !== 'undefined'
    ? parseRouteFromLocation(window.location.pathname)
    : { basePath: '', tab: 'dashboard' as const, tunnelId: null };

  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [basePath] = useState<string>(initialRoute.basePath);
  const [activeTab, setActiveTab] = useState<string>(initialRoute.tab);
  const [pendingTunnelId, setPendingTunnelId] = useState<number | null>(initialRoute.tunnelId);
  const [selectedTunnel, setSelectedTunnel] = useState<Tunnel | null>(null);
  const [wizardPreset, setWizardPreset] = useState<{ method?: string; direction?: string; remoteIP?: string; role?: string } | null>(null);

  // Shell UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('zb_sidebar_collapsed') === '1';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Global summary state for sidebar badges, header health & command palette
  const [globalTunnels, setGlobalTunnels] = useState<Tunnel[]>([]);
  const [globalHealth, setGlobalHealth] = useState<TunnelHealth[]>([]);
  const [globalForwards, setGlobalForwards] = useState<Forward[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [refreshingGlobal, setRefreshingGlobal] = useState(false);

  const loadGlobalSummary = useCallback(async () => {
    try {
      const [tuns, hlth, fwds] = await Promise.all([
        api.listTunnels().catch(() => []),
        api.getHealth().catch(() => []),
        api.listForwards().catch(() => []),
      ]);
      setGlobalTunnels(Array.isArray(tuns) ? tuns : []);
      setGlobalHealth(Array.isArray(hlth) ? hlth : []);
      setGlobalForwards(Array.isArray(fwds) ? fwds : []);
    } catch {
      // ignore background summary errors
    }
  }, []);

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

  useEffect(() => {
    if (!authenticated) return;
    loadGlobalSummary();
    const timer = setInterval(loadGlobalSummary, 10000);
    return () => clearInterval(timer);
  }, [authenticated, loadGlobalSummary, activeTab, refreshTick]);

  const navigateToTab = useCallback((tab: string, replace = false) => {
    setSelectedTunnel(null);
    setPendingTunnelId(null);
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const targetUrl = buildRoutePath(basePath, tab, null);
      if (window.location.pathname !== targetUrl) {
        if (replace) {
          window.history.replaceState({ tab, tunnelId: null }, '', targetUrl);
        } else {
          window.history.pushState({ tab, tunnelId: null }, '', targetUrl);
        }
      }
    }
  }, [basePath]);

  const navigateToTunnel = useCallback((tun: Tunnel) => {
    setPendingTunnelId(null);
    setSelectedTunnel(tun);
    setActiveTab('tunnels');
    if (typeof window !== 'undefined') {
      const targetUrl = buildRoutePath(basePath, 'tunnels', tun.id);
      if (window.location.pathname !== targetUrl) {
        window.history.pushState({ tab: 'tunnels', tunnelId: tun.id }, '', targetUrl);
      }
    }
  }, [basePath]);

  // Keep URL normalized on initial load & handle browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const current = parseRouteFromLocation(window.location.pathname);
    const canonical = buildRoutePath(current.basePath, current.tab, current.tunnelId);
    if (window.location.pathname !== canonical) {
      window.history.replaceState({ tab: current.tab, tunnelId: current.tunnelId }, '', canonical);
    }

    const onPopState = () => {
      const parsed = parseRouteFromLocation(window.location.pathname);
      setActiveTab(parsed.tab);
      if (parsed.tunnelId) {
        setPendingTunnelId(parsed.tunnelId);
      } else {
        setPendingTunnelId(null);
        setSelectedTunnel(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Resolve deep-linked /tunnels/:id on refresh or popstate
  useEffect(() => {
    if (!authenticated || !pendingTunnelId) return;
    const found = globalTunnels.find((tun) => tun.id === pendingTunnelId);
    if (found) {
      setSelectedTunnel(found);
      setPendingTunnelId(null);
      return;
    }
    let cancelled = false;
    api.getTunnel(pendingTunnelId)
      .then((tun) => {
        if (!cancelled && tun) {
          setSelectedTunnel(tun);
          setPendingTunnelId(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPendingTunnelId(null);
          navigateToTab('tunnels', true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated, pendingTunnelId, globalTunnels, navigateToTab]);

  // Global Ctrl+K / Cmd+K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authenticated) {
          setPaletteOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authenticated]);

  const handleToggleCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('zb_sidebar_collapsed', next ? '1' : '0');
      return next;
    });
  };

  const handleRefreshAll = async () => {
    setRefreshingGlobal(true);
    await loadGlobalSummary();
    setRefreshTick((t) => t + 1);
    setTimeout(() => setRefreshingGlobal(false), 350);
  };

  const handleLogout = async () => {
    await api.logout();
    setAuthenticated(false);
  };

  if (authenticated === null) {
    return (
      <div className="min-h-screen bg-dark-bg zb-grid-bg flex flex-col items-center justify-center gap-4 text-slate-400 text-xs">
        <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 p-[1.5px] shadow-glow-emerald animate-pulse">
          <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
          </div>
        </div>
        <span className="font-semibold tracking-wide text-slate-500 dark:text-slate-400">
          {lang === 'fa' ? 'در حال اتصال به هسته زیروبن...' : 'Connecting to ZeroBan Control Plane...'}
        </span>
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage onLoginSuccess={() => setAuthenticated(true)} />;
  }

  const getPageMeta = () => {
    const isFA = lang === 'fa';
    if (selectedTunnel) {
      return {
        title: `${t.tunnelName}: ${selectedTunnel.name}`,
        subtitle: isFA ? 'بررسی عمیق وضعیت سلامت، ترافیک و فورواردهای تانل' : 'Deep tunnel telemetry, health matrix & port rules',
      };
    }
    switch (activeTab) {
      case 'dashboard':
        return {
          title: t.dashboard,
          subtitle: isFA ? 'مرکز فرماندهی بلادرنگ تانل‌ها، توپولوژی شبکه و لاگ‌ها' : 'Real-time tunnel command center, topology & logs',
        };
      case 'tunnels':
        return {
          title: t.tunnels,
          subtitle: isFA ? 'مدیریت، پایش و پیکربندی حامل‌های ارتباطی دوطرفه' : 'Manage, monitor and configure bidirectional carriers',
        };
      case 'new-tunnel':
        return {
          title: t.newTunnel,
          subtitle: isFA ? 'راه‌اندازی گام‌به‌گام تانل ضد فیلترینگ بین سرور ایران و خارج' : 'Step-by-step anti-DPI tunnel setup wizard',
        };
      case 'pair':
        return {
          title: t.pair,
          subtitle: isFA ? 'همگام‌سازی خودکار سرور با پیوند رمزنگاری‌شده zb://' : 'Instant peer synchronization via zb:// link',
        };
      case 'diagnostics':
        return {
          title: t.diagnostics,
          subtitle: isFA ? 'بنچمارک هوشمند پروتکل‌ها، کشف PMTU و تست تاب‌آوری' : 'Protocol benchmark suite, PMTU & soak testing',
        };
      case 'settings':
        return {
          title: t.settings,
          subtitle: isFA ? 'امنیت پنل، هشدارهای تلگرام، ورود دو مرحله‌ای و پشتیبان‌گیری' : 'Security, Telegram alerts, 2FA & system backups',
        };
      default:
        return { title: t.dashboard, subtitle: '' };
    }
  };

  const pageMeta = getPageMeta();
  const enabledTunnels = globalTunnels.filter((tun) => tun.enabled);
  const systemHealthy =
    enabledTunnels.length === 0 ||
    globalHealth.length === 0 ||
    globalHealth.filter((h) => h.enabled).every((h) => h.healthy);

  return (
    <div className="flex min-h-screen bg-dark-bg zb-grid-bg relative">
      {/* Subtle top ambient gradient */}
      <div className="fixed top-0 left-1/3 w-[520px] h-[220px] bg-emerald-500/[0.06] rounded-full blur-[110px] pointer-events-none z-0" />
      <div className="fixed bottom-0 right-1/4 w-[480px] h-[220px] bg-cyan-500/[0.05] rounded-full blur-[110px] pointer-events-none z-0" />

      <Sidebar
        activeTab={selectedTunnel ? 'tunnels' : activeTab}
        setActiveTab={(tab) => navigateToTab(tab)}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        tunnelCount={globalTunnels.length}
        forwardCount={globalForwards.length}
      />

      <main className="flex-1 flex flex-col min-w-0 relative z-10">
        <Header
          title={pageMeta.title}
          subtitle={pageMeta.subtitle}
          isHealthy={systemHealthy}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onRefreshGlobal={handleRefreshAll}
          refreshing={refreshingGlobal}
        />

        <div key={`${activeTab}-${selectedTunnel?.id || 'root'}-${refreshTick}`} className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1400px] w-full mx-auto animate-slide-up-fade">
          {selectedTunnel ? (
            <TunnelDetail
              tunnel={selectedTunnel}
              onBack={() => navigateToTab('tunnels')}
              onRefresh={() => {
                loadGlobalSummary();
              }}
            />
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <Dashboard
                  onSelectTunnel={(tun) => navigateToTunnel(tun)}
                  onNavigate={(tab) => navigateToTab(tab)}
                />
              )}
              {activeTab === 'tunnels' && (
                <TunnelsPage
                  onSelectTunnel={(tun) => navigateToTunnel(tun)}
                  onNavigate={(tab) => navigateToTab(tab)}
                />
              )}
              {activeTab === 'new-tunnel' && (
                <div className="max-w-3xl mx-auto">
                  <NewTunnelWizard
                    preset={wizardPreset}
                    onComplete={() => {
                      setWizardPreset(null);
                      loadGlobalSummary();
                      navigateToTab('tunnels');
                    }}
                    onCancel={() => {
                      setWizardPreset(null);
                      navigateToTab('tunnels');
                    }}
                  />
                </div>
              )}
              {activeTab === 'pair' && (
                <PairPage
                  onSuccess={() => {
                    loadGlobalSummary();
                    navigateToTab('tunnels');
                  }}
                />
              )}
              {activeTab === 'diagnostics' && (
                <DiagnosticsPage
                  onSelectForTunnel={(method, direction, remoteIP, role) => {
                    setWizardPreset({ method, direction, remoteIP, role });
                    navigateToTab('new-tunnel');
                  }}
                />
              )}
              {activeTab === 'settings' && <SettingsPage />}
            </>
          )}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tunnels={globalTunnels}
        onNavigate={(tab) => navigateToTab(tab)}
        onSelectTunnel={(tun) => navigateToTunnel(tun)}
      />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
