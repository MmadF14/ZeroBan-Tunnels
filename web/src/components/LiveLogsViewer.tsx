import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  Terminal,
  Play,
  Pause,
  Trash2,
  Copy,
  Check,
  ArrowDown,
  Search,
  ShieldAlert,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { api } from '../api/client';
import { LogEntry } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';

interface LiveLogsViewerProps {
  maxEntries?: number;
}

export const LiveLogsViewer: React.FC<LiveLogsViewerProps> = ({ maxEntries = 400 }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [filterLevel, setFilterLevel] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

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
          // ignore non-JSON heartbeat lines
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

  const counts = useMemo(() => {
    const c = { ALL: logs.length, INFO: 0, WARN: 0, ERROR: 0, DEBUG: 0 };
    for (const l of logs) {
      const lv = (l?.level || 'INFO').toUpperCase();
      if (lv === 'WARN' || lv === 'WARNING') c.WARN++;
      else if (lv === 'ERROR') c.ERROR++;
      else if (lv === 'DEBUG') c.DEBUG++;
      else c.INFO++;
    }
    return c;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (!log) return false;
      const lv = (log.level || '').toUpperCase();
      if (filterLevel !== 'ALL') {
        if (filterLevel === 'WARN' && lv !== 'WARN' && lv !== 'WARNING') return false;
        if (filterLevel !== 'WARN' && lv !== filterLevel) return false;
      }
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchMsg = (log.message || '').toLowerCase().includes(q);
        const matchAttrs = log.attrs ? JSON.stringify(log.attrs).toLowerCase().includes(q) : false;
        return matchMsg || matchAttrs;
      }
      return true;
    });
  }, [logs, filterLevel, searchQuery]);

  const handleClear = async () => {
    try {
      await api.clearLogs();
    } catch {
      // ignore
    }
    setLogs([]);
    toast.info(isFA ? 'تاریخچه لاگ‌ها پاکسازی شد' : 'Logs cleared');
  };

  const handleCopy = () => {
    const text = filteredLogs
      .map((l) => `[${l.time}] [${l.level}] ${l.message} ${l.attrs ? JSON.stringify(l.attrs) : ''}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success(isFA ? 'لاگ‌ها در کلیپ‌بورد کپی شدند' : 'Logs copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const getLevelBadgeClass = (level = 'INFO') => {
    switch (level.toUpperCase()) {
      case 'ERROR':
        return 'text-rose-400 bg-rose-500/15 border-rose-500/30';
      case 'WARN':
      case 'WARNING':
        return 'text-amber-400 bg-amber-500/15 border-amber-500/30';
      case 'DEBUG':
        return 'text-purple-400 bg-purple-500/15 border-purple-500/30';
      default:
        return 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30';
    }
  };

  const levelTabs = [
    { id: 'ALL', label: 'ALL', count: counts.ALL },
    { id: 'INFO', label: 'INFO', count: counts.INFO },
    { id: 'WARN', label: 'WARN', count: counts.WARN },
    { id: 'ERROR', label: 'ERR', count: counts.ERROR },
  ];

  return (
    <div
      className={`bento-card rounded-3xl overflow-hidden flex flex-col transition-all duration-300 ${
        expanded ? 'fixed inset-4 z-50 h-auto shadow-2xl' : 'h-[470px]'
      }`}
    >
      {/* Pro Terminal Top Chrome */}
      <div className="px-4 sm:px-5 py-3.5 bg-slate-50/90 dark:bg-[#0b1222] border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* macOS style traffic dots */}
          <div className="hidden sm:flex items-center gap-1.5" dir="ltr">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
          </div>

          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-500" />
            <h4 className="font-extrabold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
              {t.liveLogs}
            </h4>
            <span
              dir="ltr"
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                isConnected
                  ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                  : 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
              {isConnected ? 'SSE LIVE' : 'OFFLINE'}
            </span>
          </div>
        </div>

        {/* Controls Toolbar */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Segmented Level Filter */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-200/70 dark:bg-[#060a14] border border-slate-200 dark:border-slate-800" dir="ltr">
            {levelTabs.map((lv) => (
              <button
                key={lv.id}
                type="button"
                onClick={() => setFilterLevel(lv.id)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold transition-all flex items-center gap-1 ${
                  filterLevel === lv.id
                    ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>{lv.label}</span>
                {lv.count > 0 && <span className="opacity-70">{lv.count}</span>}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder={isFA ? 'فیلتر سریع...' : 'Filter logs...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-white dark:bg-[#060a14] border border-slate-200 dark:border-slate-800 rounded-xl pr-8 pl-2.5 py-1 text-[11px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500/60 w-32 sm:w-44"
            />
          </div>

          {/* Pause / Resume */}
          <button
            type="button"
            onClick={() => setIsPaused(!isPaused)}
            className={`px-2.5 py-1 rounded-xl border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
              isPaused
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400'
                : 'bg-white dark:bg-[#060a14] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {isPaused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3" />}
            <span className="hidden sm:inline">{isPaused ? (isFA ? 'ادامه' : 'Resume') : isFA ? 'توقف' : 'Pause'}</span>
          </button>

          {/* Auto Scroll */}
          <button
            type="button"
            onClick={() => setAutoScroll(!autoScroll)}
            title="Auto-scroll"
            className={`p-1.5 rounded-xl border transition-colors ${
              autoScroll
                ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-600 dark:text-cyan-400'
                : 'bg-white dark:bg-[#060a14] border-slate-200 dark:border-slate-800 text-slate-400'
            }`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>

          {/* Copy */}
          <button
            type="button"
            onClick={handleCopy}
            title="Copy logs"
            className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#060a14] text-slate-600 dark:text-slate-300 hover:text-emerald-500 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          {/* Clear */}
          <button
            type="button"
            onClick={handleClear}
            title="Clear logs"
            className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#060a14] text-slate-400 hover:text-rose-500 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {/* Expand / Fullscreen */}
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            title={expanded ? 'Minimize' : 'Maximize'}
            className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#060a14] text-slate-500 dark:text-slate-300 hover:text-cyan-400 transition-colors"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Stream Body */}
      <div
        ref={containerRef}
        className="flex-1 p-3 overflow-y-auto font-mono text-[11px] leading-relaxed bg-[#04070f] text-slate-200 select-text"
        dir="ltr"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-2">
            <Terminal className="w-8 h-8 opacity-30 text-emerald-400" />
            <p className="text-xs font-sans">
              {isFA
                ? 'در انتظار دریافت رویدادهای زنده از موتور تانل...'
                : 'Waiting for structured log events from engine...'}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredLogs.map((log, idx) => (
              <div
                key={log.id ?? idx}
                className="py-1 px-2 hover:bg-white/[0.035] flex items-start gap-2.5 rounded-lg transition-colors"
              >
                <span className="text-slate-600 shrink-0 text-[10px] w-7 text-right select-none pt-0.5">
                  {idx + 1}
                </span>

                <span className="text-slate-500 shrink-0 text-[10px] select-none pt-0.5">
                  {log.time ? new Date(log.time).toLocaleTimeString() : '--:--:--'}
                </span>

                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 uppercase ${getLevelBadgeClass(
                    log.level
                  )}`}
                >
                  {log.level || 'INFO'}
                </span>

                <span className="text-slate-100 flex-1 break-words">{log.message}</span>

                {log.attrs && Object.keys(log.attrs).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px] shrink-0">
                    {Object.entries(log.attrs).map(([k, v]) => (
                      <span
                        key={k}
                        className="px-1.5 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300"
                      >
                        <span className="text-slate-500">{k}=</span>
                        <span className="text-cyan-300">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Status Bar */}
      <div
        className="px-4 py-2 bg-slate-50 dark:bg-[#080d1a] border-t border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between font-mono"
        dir="ltr"
      >
        <div className="flex items-center gap-4">
          <span>
            Showing <strong className="text-slate-800 dark:text-slate-200">{filteredLogs.length}</strong> / {logs.length}
          </span>
          {isPaused && (
            <span className="text-amber-500 flex items-center gap-1 font-bold">
              <ShieldAlert className="w-3.5 h-3.5" /> PAUSED
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-400 dark:text-slate-500">
          slog • ZeroBan Telemetry Stream
        </div>
      </div>
    </div>
  );
};
