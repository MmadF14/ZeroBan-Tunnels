import React from 'react';
import { 
  LayoutDashboard, 
  Network, 
  PlusCircle, 
  Link2, 
  ArrowLeftRight, 
  Activity, 
  Settings, 
  LogOut, 
  Languages,
  ShieldCheck
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, onLogout }) => {
  const { t, lang, toggleLang } = useLanguage();

  const navItems = [
    { id: 'dashboard', label: t.dashboard, icon: LayoutDashboard },
    { id: 'tunnels', label: t.tunnels, icon: Network },
    { id: 'new-tunnel', label: t.newTunnel, icon: PlusCircle },
    { id: 'pair', label: t.pair, icon: Link2 },
    { id: 'forwards', label: t.forwards, icon: ArrowLeftRight },
    { id: 'diagnostics', label: t.diagnostics, icon: Activity },
    { id: 'settings', label: t.settings, icon: Settings },
  ];

  return (
    <aside className="w-64 bg-dark-surface border-r border-dark-border flex flex-col justify-between p-4 min-h-screen">
      <div>
        {/* Brand */}
        <div className="flex items-center gap-3 px-3 py-4 mb-6 border-b border-dark-border">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-extrabold text-base tracking-wide bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              {t.appName}
            </h1>
            <p className="text-[11px] text-dark-muted font-medium">v1.0 • Anti-DPI</p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 ${
                  active
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-sm shadow-emerald-500/10'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-dark-card/50'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer / Controls */}
      <div className="space-y-2 pt-4 border-t border-dark-border">
        {/* Language Toggle */}
        <button
          onClick={toggleLang}
          className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-slate-400 hover:text-slate-200 hover:bg-dark-card/50 text-xs transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Languages className="w-4 h-4 text-cyan-400" />
            <span>{t.language}</span>
          </div>
          <span className="px-2 py-0.5 rounded-md bg-dark-card text-emerald-400 font-mono text-[11px] uppercase">
            {lang}
          </span>
        </button>

        {/* Logout */}
        <button
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-rose-400/80 hover:text-rose-400 hover:bg-rose-500/10 text-xs font-medium transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{t.logout}</span>
        </button>
      </div>
    </aside>
  );
};
