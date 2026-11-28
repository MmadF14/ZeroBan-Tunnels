import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { Shield, Radio, CheckCircle2, AlertTriangle, Sun, Moon } from 'lucide-react';

interface HeaderProps {
  title: string;
  isHealthy?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ title, isHealthy = true }) => {
  const { t } = useLanguage();
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#090d16]/90 backdrop-blur-md px-6 flex items-center justify-between sticky top-0 z-20 transition-colors duration-200">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h2>
      </div>

      <div className="flex items-center gap-3">
        {/* Node status pills */}
        <div className="hidden sm:flex items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>{t.iranNode}</span>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
            <span className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse"></span>
            <span>{t.kharejNode}</span>
          </div>
        </div>

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-xl bg-slate-100 dark:bg-[#131e36] hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 transition-colors shadow-sm"
          title={theme === 'dark' ? 'تغییر به تم روشن (Light Mode)' : 'تغییر به تم تیره (Dark Mode)'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
        </button>

        {/* System Health Badge */}
        <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
          isHealthy 
            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30' 
            : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30'
        }`}>
          {isHealthy ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t.operational}</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t.degraded}</span>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
