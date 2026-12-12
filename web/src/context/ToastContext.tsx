import React, { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

interface ToastContextType {
  toast: (opts: { type?: ToastType; title: string; description?: string; duration?: number }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    ({
      type = 'info',
      title,
      description,
      duration = 4200,
    }: {
      type?: ToastType;
      title: string;
      description?: string;
      duration?: number;
    }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, description }]);
      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }
    },
    [removeToast]
  );

  const success = useCallback((title: string, description?: string) => toast({ type: 'success', title, description }), [toast]);
  const error = useCallback((title: string, description?: string) => toast({ type: 'error', title, description, duration: 5500 }), [toast]);
  const warning = useCallback((title: string, description?: string) => toast({ type: 'warning', title, description }), [toast]);
  const info = useCallback((title: string, description?: string) => toast({ type: 'info', title, description }), [toast]);

  const getStyle = (type: ToastType) => {
    switch (type) {
      case 'success':
        return {
          icon: CheckCircle2,
          border: 'border-emerald-500/35',
          iconBg: 'bg-emerald-500/15 text-emerald-500 dark:text-emerald-400',
          bar: 'bg-emerald-500',
        };
      case 'error':
        return {
          icon: AlertCircle,
          border: 'border-rose-500/35',
          iconBg: 'bg-rose-500/15 text-rose-500 dark:text-rose-400',
          bar: 'bg-rose-500',
        };
      case 'warning':
        return {
          icon: AlertTriangle,
          border: 'border-amber-500/35',
          iconBg: 'bg-amber-500/15 text-amber-500 dark:text-amber-400',
          bar: 'bg-amber-500',
        };
      default:
        return {
          icon: Info,
          border: 'border-cyan-500/35',
          iconBg: 'bg-cyan-500/15 text-cyan-500 dark:text-cyan-400',
          bar: 'bg-cyan-500',
        };
    }
  };

  return (
    <ToastContext.Provider value={{ toast, success, error, warning, info }}>
      {children}
      <div className="fixed bottom-5 left-5 rtl:left-5 rtl:right-auto ltr:right-5 ltr:left-auto z-[100] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((item) => {
          const st = getStyle(item.type);
          const Icon = st.icon;
          return (
            <div
              key={item.id}
              className={`pointer-events-auto relative overflow-hidden bento-card rounded-2xl p-3.5 border ${st.border} shadow-2xl animate-slide-up-fade flex items-start gap-3`}
            >
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${st.iconBg}`}>
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-snug">{item.title}</p>
                {item.description && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed break-words">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeToast(item.id)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <div className={`absolute bottom-0 inset-x-0 h-[2px] ${st.bar} opacity-75`} />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      toast: () => {},
      success: () => {},
      error: () => {},
      warning: () => {},
      info: () => {},
    };
  }
  return ctx;
};
