import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  CheckCircle2,
  AlertTriangle,
  Sun,
  Moon,
  Search,
  Menu,
  RefreshCw,
  Command,
  ShieldCheck
} from 'lucide-react';

interface HeaderProps {
  title: string;
  subtitle?: string;
  isHealthy?: boolean;
  onOpenMobileMenu?: () => void;
  onOpenCommandPalette?: () => void;
  onRefreshGlobal?: () => void;
  refreshing?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  isHealthy = true,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onRefreshGlobal,
  refreshing = false,
}) => {
  const { t, lang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const isFA = lang === 'fa';

  return (
    <header className="h-16 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#050811]/80 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 transition-colors duration-200">
      {/* Left / Start: Hamburger + Title */}
      <div className="flex items-center gap-3 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
          </div>
          {subtitle && (
            <p className="hidden md:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {/* Center / Command Bar Trigger */}
      {onOpenCommandPalette && (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden md:flex items-center justify-between gap-6 px-3.5 py-2 rounded-2xl bg-slate-100/90 hover:bg-slate-200/70 dark:bg-[#0d1528]/90 dark:hover:bg-[#131e38] border border-slate-200/90 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 transition-all w-64 lg:w-80 shadow-inner"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">
              {isFA ? 'جستجو یا اجرای دستور سریع...' : 'Search tunnels or commands...'}
            </span>
          </span>
          <kbd
            dir="ltr"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0"
          >
            <Command className="w-2.5 h-2.5" />K
          </kbd>
        </button>
      )}

      {/* Right / End Controls */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Mobile search icon */}
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="md:hidden p-2 rounded-xl bg-slate-100 dark:bg-[#0d1528] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            title="Search (Ctrl+K)"
          >
            <Search className="w-4 h-4" />
          </button>
        )}

        {/* Dual Node Telemetry Pill */}
        <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-slate-100/90 dark:bg-[#0d1528]/90 border border-slate-200/80 dark:border-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{t.iranNode}</span>
          </span>
          <span className="text-slate-300 dark:text-slate-700 mx-1">⇄</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse" />
            <span>{t.kharejNode}</span>
          </span>
        </div>

        {/* Refresh Button */}
        {onRefreshGlobal && (
          <button
            type="button"
            onClick={onRefreshGlobal}
            title={isFA ? 'بروزرسانی وضعیت شبکه' : 'Refresh status'}
            className="p-2 rounded-xl bg-slate-100 dark:bg-[#0d1528] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-emerald-500' : ''}`} />
          </button>
        )}

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-xl bg-slate-100 dark:bg-[#0d1528] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition-all"
          title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-500" />
          )}
        </button>

        {/* System Health Status Badge */}
        <div
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-bold border transition-all ${
            isHealthy
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 shadow-sm shadow-emerald-500/10'
              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
          }`}
        >
          {isHealthy ? (
            <>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
              <span className="hidden sm:inline">{t.operational}</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              <span className="hidden sm:inline">{t.degraded}</span>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
