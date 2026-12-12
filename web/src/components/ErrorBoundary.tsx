import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050811] zb-grid-bg flex items-center justify-center p-6 text-right" dir="rtl">
          <div className="max-w-md w-full bento-card p-7 rounded-3xl border border-rose-500/30 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto shadow-glow-rose">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-100">خطایی در بارگذاری رابط رخ داد</h3>
              <p className="text-xs text-slate-400 mt-1">لطفاً صفحه را مجدداً بارگذاری نمایید.</p>
            </div>
            <p className="text-xs text-rose-300 leading-relaxed font-mono text-left bg-[#0a1020] border border-slate-800 p-3.5 rounded-2xl overflow-x-auto max-h-36" dir="ltr">
              {this.state.error?.message || 'Unknown runtime error'}
            </p>
            <button
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
              className="zb-btn-primary w-full py-3"
            >
              <RefreshCw className="w-4 h-4" />
              <span>بارگذاری مجدد پنل</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
