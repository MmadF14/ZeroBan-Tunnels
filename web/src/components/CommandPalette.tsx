import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  LayoutDashboard,
  Network,
  Plus,
  Link2,
  ArrowLeftRight,
  Activity,
  Settings,
  Sun,
  Moon,
  Languages,
  Zap,
  Server,
  CornerDownLeft,
  Command
} from 'lucide-react';
import { Tunnel } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tunnels: Tunnel[];
  onNavigate: (tab: string) => void;
  onSelectTunnel: (tunnel: Tunnel) => void;
}

interface PaletteAction {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  badge?: string;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  tunnels,
  onNavigate,
  onSelectTunnel,
}) => {
  const { t, lang, toggleLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const isFA = lang === 'fa';
    const base: PaletteAction[] = [
      {
        id: 'nav-new-tunnel',
        group: isFA ? 'عملیات سریع' : 'Quick Actions',
        title: isFA ? 'ساخت تانل جدید (ویزارد هوشمند)' : 'Create New Tunnel (Wizard)',
        subtitle: isFA ? 'راه‌اندازی حامل ضد فیلتر جدید بین ایران و خارج' : 'Configure a new anti-DPI carrier tunnel',
        icon: <Plus className="w-4 h-4 text-emerald-400" />,
        badge: 'Action',
        run: () => onNavigate('new-tunnel'),
      },
      {
        id: 'nav-pair',
        group: isFA ? 'عملیات سریع' : 'Quick Actions',
        title: isFA ? 'اتصال سریع تانل با لینک zb://' : 'Pair Tunnel via zb:// Link',
        subtitle: isFA ? 'ورود پیوند اختصاصی سرور مقابل' : 'Import pairing link from peer server',
        icon: <Link2 className="w-4 h-4 text-cyan-400" />,
        badge: 'zb://',
        run: () => onNavigate('pair'),
      },
      {
        id: 'nav-benchmark',
        group: isFA ? 'عملیات سریع' : 'Quick Actions',
        title: isFA ? 'اجرای بنچمارک و سنجش پروتکل‌ها' : 'Run Protocol Benchmark Suite',
        subtitle: isFA ? 'یافتن سریع‌ترین و پایدارترین پروتکل روی خط فعلی' : 'Find best anti-DPI transport automatically',
        icon: <Zap className="w-4 h-4 text-amber-400" />,
        badge: 'Benchmark',
        run: () => onNavigate('diagnostics'),
      },
      {
        id: 'nav-dashboard',
        group: isFA ? 'بخش‌های پنل' : 'Navigation',
        title: t.dashboard,
        subtitle: isFA ? 'نمای کلی شبکه، توپولوژی زنده و لاگ‌ها' : 'Overview, live topology & logs',
        icon: <LayoutDashboard className="w-4 h-4 text-emerald-400" />,
        run: () => onNavigate('dashboard'),
      },
      {
        id: 'nav-tunnels',
        group: isFA ? 'بخش‌های پنل' : 'Navigation',
        title: t.tunnels,
        subtitle: isFA ? 'مدیریت تانل‌ها، حامل‌ها و پورت‌های فوروارد' : 'Manage tunnels, carriers & forwards',
        icon: <Network className="w-4 h-4 text-cyan-400" />,
        run: () => onNavigate('tunnels'),
      },
      {
        id: 'nav-diagnostics',
        group: isFA ? 'بخش‌های پنل' : 'Navigation',
        title: t.diagnostics,
        subtitle: isFA ? 'PMTU، Traceroute، Conntrack و تست تاب‌آوری' : 'PMTU, Traceroute, Conntrack & Soak tests',
        icon: <Activity className="w-4 h-4 text-amber-400" />,
        run: () => onNavigate('diagnostics'),
      },
      {
        id: 'nav-settings',
        group: isFA ? 'بخش‌های پنل' : 'Navigation',
        title: t.settings,
        subtitle: isFA ? 'امنیت، ربات تلگرام، 2FA و نسخه پشتیبان' : 'Security, Telegram alerts, 2FA & Backup',
        icon: <Settings className="w-4 h-4 text-slate-400" />,
        run: () => onNavigate('settings'),
      },
      {
        id: 'pref-theme',
        group: isFA ? 'ترجیحات ظاهر' : 'Preferences',
        title: theme === 'dark' ? (isFA ? 'تغییر به پوسته روشن (Light Mode)' : 'Switch to Light Mode') : (isFA ? 'تغییر به پوسته تیره (Obsidian Dark)' : 'Switch to Dark Mode'),
        icon: theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-400" />,
        run: () => toggleTheme(),
      },
      {
        id: 'pref-lang',
        group: isFA ? 'ترجیحات ظاهر' : 'Preferences',
        title: isFA ? 'Switch Language to English' : 'تغییر زبان به فارسی',
        icon: <Languages className="w-4 h-4 text-cyan-400" />,
        run: () => toggleLang(),
      },
    ];

    const tunnelActions: PaletteAction[] = (tunnels || []).map((tun) => ({
      id: `tun-${tun.id}`,
      group: isFA ? 'تانل‌های موجود' : 'Active Tunnels',
      title: `${tun.name}`,
      subtitle: `${tun.method} • Port ${tun.port} • ${tun.subnet}`,
      icon: <Server className={`w-4 h-4 ${tun.enabled ? 'text-emerald-400' : 'text-slate-400'}`} />,
      badge: tun.role === 'iran' ? 'Iran' : 'Kharej',
      run: () => onSelectTunnel(tun),
    }));

    return [...tunnelActions, ...base];
  }, [tunnels, lang, t, theme, onNavigate, onSelectTunnel, toggleTheme, toggleLang]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        (a.subtitle && a.subtitle.toLowerCase().includes(q)) ||
        (a.badge && a.badge.toLowerCase().includes(q))
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center pt-[12vh] px-4 bg-slate-950/75 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#0b1222] border border-slate-200 dark:border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden animate-slide-up-fade"
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-emerald-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === 'fa' ? 'جستجوی سریع تانل، صفحه یا دستور...' : 'Search tunnels, pages, or commands...'}
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {lang === 'fa' ? 'موردی با این عبارت یافت نشد.' : 'No matching commands or tunnels found.'}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              return (
                <React.Fragment key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-2xl text-right rtl:text-right ltr:text-left transition-all ${
                      isSelected
                        ? 'bg-emerald-500/12 text-slate-900 dark:text-white border border-emerald-500/30'
                        : 'text-slate-700 dark:text-slate-300 border border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-center shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{item.title}</div>
                        {item.subtitle && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                          {item.badge}
                        </span>
                      )}
                      {isSelected && <CornerDownLeft className="w-3.5 h-3.5 text-emerald-500" />}
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#080d1a] border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">↑↓</kbd>
              <span>{lang === 'fa' ? 'پیمایش' : 'Navigate'}</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">↵</kbd>
              <span>{lang === 'fa' ? 'اجرا' : 'Select'}</span>
            </span>
          </div>
          <div className="flex items-center gap-1 font-mono text-[10px] text-emerald-500">
            <Command className="w-3 h-3" />
            <span>ZeroBan Quick Command</span>
          </div>
        </div>
      </div>
    </div>
  );
};
