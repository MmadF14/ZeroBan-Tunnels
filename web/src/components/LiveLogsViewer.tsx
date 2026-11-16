import React, { useEffect, useState, useRef } from 'react';
import { Terminal, Play, Pause, Trash2, Copy, Check, ArrowDown, Search, ShieldAlert, Filter } from 'lucide-react';
import { api } from '../api/client';
import { LogEntry } from '../types';

interface LiveLogsViewerProps {
  maxEntries?: number;
}

export const LiveLogsViewer: React.FC<LiveLogsViewerProps> = ({ maxEntries = 400 }) => {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [filterLevel, setFilterLevel] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);

  const logsEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  useEffect(() => {
    const token = localStorage.getItem('zb_token') || '';
    const base = api.getBaseUrl();
    const streamUrl = `${base}/api/logs/stream${token ? `?token=${encodeURIComponent(token)}` : ''}`;

    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource(streamUrl);

      eventSource.onopen = () => {
        setIsConnected(true);
      };

      eventSource.onmessage = (event) => {
        if (!event.data || event.data.trim() === '') return;
        try {
          const entry: LogEntry = JSON.parse(event.data);
          if (!pausedRef.current) {
            setLogs((prev) => {
              const updated = [...prev, entry];
              return updated.length > maxEntries ? updated.slice(updated.length - maxEntries) : updated;
            });
          }
        } catch {
          // ignore parse error of raw lines
        }
      };

      eventSource.onerror = () => {
        setIsConnected(false);
      };
    } catch {
      setIsConnected(false);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [maxEntries]);

  useEffect(() => {
    if (autoScroll && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const handleClear = async () => {
    try {
      await api.clearLogs();
    } catch {
      // ignore
    }
    setLogs([]);
  };

  const handleCopy = () => {
    const text = filteredLogs
      .map((l) => `[${l.time}] [${l.level}] ${l.message} ${l.attrs ? JSON.stringify(l.attrs) : ''}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredLogs = logs.filter((log) => {
    if (!log) return false;
    if (filterLevel !== 'ALL' && (log.level || '').toUpperCase() !== filterLevel) {
      return false;
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      const matchMsg = (log.message || '').toLowerCase().includes(q);
      const matchAttrs = log.attrs ? JSON.stringify(log.attrs).toLowerCase().includes(q) : false;
      return matchMsg || matchAttrs;
    }
    return true;
  });

  const getLevelBadgeClass = (level: string) => {
    switch (level.toUpperCase()) {
      case 'ERROR':
        return 'text-rose-400 bg-rose-500/10 border-rose-500/20';
      case 'WARN':
      case 'WARNING':
        return 'text-amber-400 bg-amber-500/10 border-amber-500/20';
      case 'DEBUG':
        return 'text-purple-400 bg-purple-500/10 border-purple-500/20';
      case 'INFO':
      default:
        return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
    }
  };

  return (
    <div className="glass-panel rounded-2xl overflow-hidden border border-slate-200 dark:border-dark-border flex flex-col h-[460px] shadow-sm dark:shadow-xl transition-colors">
      {/* Header & Controls Bar */}
      <div className="p-4 bg-slate-50/95 dark:bg-dark-card/90 border-b border-slate-200 dark:border-dark-border flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
            <Terminal className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">جریان زنده لاگ‌های سامانه (Live Logs)</h4>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono ${
                  isConnected
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                  }`}
                />
                {isConnected ? 'SSE Live' : 'Disconnected'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              پایش بلادرنگ و ساختاریافته رویدادها، وضعیت حامل‌ها و فورواردرها
            </p>
          </div>
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Level Filter */}
          <div className="flex items-center gap-1 bg-white dark:bg-dark-surface/80 border border-slate-200 dark:border-dark-border rounded-xl px-2 py-1 text-slate-700 dark:text-slate-300 shadow-sm">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value)}
              className="bg-transparent border-none text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-white dark:bg-dark-surface text-slate-800 dark:text-slate-200">همه سطوح (All)</option>
              <option value="INFO" className="bg-white dark:bg-dark-surface text-emerald-600 dark:text-emerald-400">INFO</option>
              <option value="WARN" className="bg-white dark:bg-dark-surface text-amber-600 dark:text-amber-400">WARN</option>
              <option value="ERROR" className="bg-white dark:bg-dark-surface text-rose-600 dark:text-rose-400">ERROR</option>
              <option value="DEBUG" className="bg-white dark:bg-dark-surface text-purple-600 dark:text-purple-400">DEBUG</option>
            </select>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="جستجو در لاگ‌ها..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-white dark:bg-dark-surface/80 border border-slate-200 dark:border-dark-border rounded-xl pr-8 pl-3 py-1 text-[11px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 w-36 sm:w-44 shadow-sm"
            />
          </div>

          {/* Pause / Resume */}
          <button
            onClick={() => setIsPaused(!isPaused)}
            title={isPaused ? 'ادامه جریان' : 'توقف موقت'}
            className={`p-1.5 rounded-xl border transition-colors flex items-center gap-1 px-2.5 ${
              isPaused
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
                : 'bg-white dark:bg-dark-surface/80 border-slate-200 dark:border-dark-border text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-dark-card shadow-sm'
            }`}
          >
            {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
            <span className="text-[11px] font-medium">{isPaused ? 'ادامه' : 'توقف'}</span>
          </button>

          {/* Auto Scroll Toggle */}
          <button
            onClick={() => setAutoScroll(!autoScroll)}
            title={autoScroll ? 'اسکرول خودکار فعال است' : 'اسکرول خودکار غیرفعال است'}
            className={`p-1.5 rounded-xl border transition-colors ${
              autoScroll
                ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-600 dark:text-cyan-400'
                : 'bg-white dark:bg-dark-surface/80 border-slate-200 dark:border-dark-border text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shadow-sm'
            }`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>

          {/* Copy Logs */}
          <button
            onClick={handleCopy}
            title="کپی لاگ‌ها در کلیپ‌بورد"
            className="p-1.5 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface/80 text-slate-700 dark:text-slate-300 hover:text-emerald-500 hover:bg-slate-100 dark:hover:bg-dark-card transition-colors shadow-sm"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          {/* Clear Logs */}
          <button
            onClick={handleClear}
            title="پاکسازی تاریخچه لاگ‌ها"
            className="p-1.5 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface/80 text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shadow-sm"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Logs Body */}
      <div
        ref={containerRef}
        className="flex-1 p-3 overflow-y-auto font-mono text-[11px] leading-relaxed bg-[#0b0f19] divide-y divide-slate-800/30 select-text"
        dir="ltr"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-2">
            <Terminal className="w-8 h-8 opacity-40 text-slate-400" />
            <p className="text-xs">هیچ لاگی با فیلتر فعلی یافت نشد یا در انتظار دریافت پیام‌ها...</p>
          </div>
        ) : (
          filteredLogs.map((log, idx) => (
            <div
              key={log.id ?? idx}
              className="py-1 px-1.5 hover:bg-white/[0.02] flex items-start gap-2.5 rounded transition-colors group"
            >
              {/* Timestamp */}
              <span className="text-slate-500 shrink-0 text-[10px] select-none pt-0.5">
                {log.time ? new Date(log.time).toLocaleTimeString() : '--:--:--'}
              </span>

              {/* Level Badge */}
              <span
                className={`px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 uppercase ${getLevelBadgeClass(
                  log.level
                )}`}
              >
                {log.level}
              </span>

              {/* Message */}
              <span className="text-slate-200 flex-1 break-words">{log.message}</span>

              {/* Attributes (e.g. subsystem, tunnel, port) */}
              {log.attrs && Object.keys(log.attrs).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] shrink-0 text-slate-400">
                  {Object.entries(log.attrs).map(([k, v]) => (
                    <span
                      key={k}
                      className="px-1.5 py-0.5 rounded bg-slate-800/60 border border-slate-700/40 text-slate-300 font-mono"
                    >
                      <span className="text-slate-400">{k}=</span>
                      <span className="text-cyan-300">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={logsEndRef} />
      </div>

      {/* Terminal Footer Status Bar */}
      <div
        className="px-4 py-2 bg-slate-50 dark:bg-dark-card/90 border-t border-slate-200 dark:border-dark-border text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between font-mono"
        dir="ltr"
      >
        <div className="flex items-center gap-4">
          <span>Entries: <strong className="text-slate-800 dark:text-slate-200">{filteredLogs.length}</strong> / {logs.length}</span>
          {isPaused && (
            <span className="text-amber-500 dark:text-amber-400 flex items-center gap-1 font-semibold">
              <ShieldAlert className="w-3.5 h-3.5" /> STREAM PAUSED
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-400 dark:text-slate-500">
          ZeroBan Structured Broadcast Logger
        </div>
      </div>
    </div>
  );
};
