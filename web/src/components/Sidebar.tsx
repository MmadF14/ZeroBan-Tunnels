import React from 'react';
import {
  LayoutDashboard,
  Network,
  ArrowLeftRight,
  Activity,
  Settings,
  LogOut,
  Languages,
  ShieldCheck,
  Plus,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Lock
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  tunnelCount?: number;
  forwardCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  onLogout,
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
  tunnelCount = 0,
  forwardCount = 0,
}) => {
  const { t, lang, toggleLang } = useLanguage();
  const isFA = lang === 'fa';

  const mainNav = [
    { id: 'dashboard', label: t.dashboard, icon: LayoutDashboard, badge: null },
    { id: 'tunnels', label: t.tunnels, icon: Network, badge: tunnelCount > 0 ? String(tunnelCount) : null },
    { id: 'diagnostics', label: t.diagnostics, icon: Activity, badge: 'PRO' },
    { id: 'settings', label: t.settings, icon: Settings, badge: null },
  ];

  const handleNav = (id: string) => {
    setActiveTab(id);
    if (onCloseMobile) onCloseMobile();
  };

  const sidebarContent = (isMobileDrawer = false) => {
    const isSlim = collapsed && !isMobileDrawer;

    return (
      <div className="flex flex-col justify-between h-full p-3.5 select-none">
        <div className="space-y-5">
          {/* Brand Header */}
          <div className={`flex items-center ${isSlim ? 'justify-center' : 'justify-between'} px-1.5 py-2`}>
            <div
              onClick={() => handleNav('dashboard')}
              className="flex items-center gap-3 cursor-pointer group"
            >
              <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-500 to-cyan-600 p-[1px] shadow-glow-emerald shrink-0">
                <div className="w-full h-full rounded-[15px] bg-slate-950/90 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 group-hover:scale-110 transition-transform" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#080d1a]" />
              </div>

              {!isSlim && (
                <div className="min-w-0">
                  <h1 className="font-black text-sm tracking-tight bg-gradient-to-r from-slate-900 via-emerald-600 to-cyan-600 dark:from-white dark:via-emerald-300 dark:to-cyan-300 bg-clip-text text-transparent truncate">
                    {t.appName}
                  </h1>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      v1.0
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium truncate">
                      Zero-Trust Core
                    </span>
                  </div>
                </div>
              )}
            </div>

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={onCloseMobile}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              onToggleCollapse && !isSlim && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  title={isFA ? 'جمع کردن منو' : 'Collapse sidebar'}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <PanelLeftClose className="w-4 h-4 rtl:rotate-180" />
                </button>
              )
            )}
          </div>

          {/* Expand button when collapsed */}
          {isSlim && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isFA ? 'باز کردن منو' : 'Expand sidebar'}
              className="w-full flex items-center justify-center py-1.5 rounded-xl text-slate-400 hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4 rtl:rotate-180" />
            </button>
          )}

          {/* Quick CTA Buttons */}
          {!isSlim ? (
            <div className="grid grid-cols-5 gap-2 px-1">
              <button
                type="button"
                onClick={() => handleNav('new-tunnel')}
                className="col-span-3 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white text-xs font-bold shadow-lg shadow-emerald-500/20 active:scale-[0.98] transition-all"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span className="truncate">{t.newTunnel}</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('pair')}
                title={t.pair}
                className="col-span-2 flex items-center justify-center gap-1 py-2.5 px-2.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 border border-cyan-500/25 text-xs font-bold active:scale-[0.98] transition-all"
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono text-[11px]">Pair</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => handleNav('new-tunnel')}
                title={t.newTunnel}
                className="w-10 h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20 hover:scale-105 transition-transform"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </button>
              <button
                type="button"
                onClick={() => handleNav('pair')}
                title={t.pair}
                className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-500 dark:text-cyan-400 flex items-center justify-center hover:bg-cyan-500/20 transition-colors"
              >
                <Link2 className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Section Label */}
          {!isSlim && (
            <div className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {isFA ? 'مدیریت شبکه و هسته' : 'Core Control Plane'}
            </div>
          )}

          {/* Navigation Items */}
          <nav className="space-y-1">
            {mainNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  title={isSlim ? item.label : undefined}
                  className={`relative w-full flex items-center ${
                    isSlim ? 'justify-center px-0 py-3' : 'justify-between px-3 py-2.5'
                  } rounded-xl text-xs font-semibold transition-all duration-200 group ${
                    active
                      ? 'bg-gradient-to-l rtl:bg-gradient-to-l ltr:bg-gradient-to-r from-emerald-500/15 via-emerald-500/8 to-transparent text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  {/* Active side indicator bar */}
                  {active && (
                    <span className="absolute right-0 rtl:right-0 rtl:left-auto ltr:left-0 ltr:right-auto top-2 bottom-2 w-1 rounded-full bg-emerald-500 shadow-glow-emerald" />
                  )}

                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                        active
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    {!isSlim && <span className="truncate">{item.label}</span>}
                  </div>

                  {!isSlim && item.badge && (
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                        item.badge === 'PRO'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                          : active
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Area: Encryption Shield Card + Lang + Logout */}
        <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
          {!isSlim && (
            <div className="p-3 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-slate-900/5 to-cyan-500/10 dark:from-emerald-500/10 dark:via-[#0d162c] dark:to-cyan-500/10 border border-emerald-500/20 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{isFA ? 'موتور ضد فیلترینگ' : 'Anti-DPI Shield'}</span>
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                AEAD • Noise • Reality • eBPF
              </p>
            </div>
          )}

          <div className={`flex ${isSlim ? 'flex-col items-center' : 'items-center'} gap-1.5`}>
            <button
              type="button"
              onClick={toggleLang}
              title="Language / زبان"
              className={`${
                isSlim ? 'w-10 h-10 justify-center' : 'flex-1 justify-between px-3 py-2'
              } flex items-center rounded-xl text-xs bg-slate-100/80 hover:bg-slate-200/70 dark:bg-slate-800/60 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 transition-colors`}
            >
              <div className="flex items-center gap-2">
                <Languages className="w-4 h-4 text-cyan-500 shrink-0" />
                {!isSlim && <span className="font-medium">{isFA ? 'زبان' : 'Lang'}</span>}
              </div>
              {!isSlim && (
                <span className="text-[10px] uppercase font-mono font-bold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {lang}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onLogout}
              title={t.logout}
              className={`${
                isSlim ? 'w-10 h-10 justify-center' : 'px-3 py-2 gap-1.5'
              } flex items-center rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/8 hover:bg-rose-500/15 border border-rose-500/20 transition-colors`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {!isSlim && <span>{t.logout}</span>}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-white/85 dark:bg-[#080d1a]/90 backdrop-blur-xl border-r rtl:border-r-0 rtl:border-l border-slate-200/80 dark:border-slate-800/80 transition-all duration-300 z-30 ${
          collapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Drawer Backdrop & Slide-over */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/70 backdrop-blur-sm flex"
          onClick={onCloseMobile}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85vw] h-full bg-white dark:bg-[#080d1a] border-r rtl:border-r-0 rtl:border-l border-slate-200 dark:border-slate-800 shadow-2xl animate-slide-up-fade"
          >
            {sidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
