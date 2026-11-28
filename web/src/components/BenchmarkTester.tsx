import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { BenchmarkReport, BenchmarkProtocolResult } from '../types';
import {
  Zap,
  Play,
  Copy,
  Check,
  RefreshCw,
  Server,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Gauge,
  Activity,
  Layers,
  Sparkles,
  Plus,
  Filter,
  ArrowUpDown,
  Radio,
  Cpu,
  Wifi
} from 'lucide-react';

interface BenchmarkTesterProps {
  onSelectForTunnel?: (method: string, direction: string, remoteIP: string, role?: string) => void;
}

type DirectionFilter = 'all' | 'reverse' | 'direct';
type CategoryFilter = 'all' | 'anti-dpi' | 'tcp' | 'udp' | 'kernel';
type SortFilter = 'recommended' | 'latency' | 'speed' | 'loss';

export const BenchmarkTester: React.FC<BenchmarkTesterProps> = ({ onSelectForTunnel }) => {
  const { t } = useLanguage();
  const [roleTab, setRoleTab] = useState<'kharej' | 'iran'>('kharej');

  // Iran state (token generation)
  const [iranAddrInput, setIranAddrInput] = useState('');
  const [iranPortInput, setIranPortInput] = useState('');
  const [generatingToken, setGeneratingToken] = useState(false);
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Kharej state (running benchmark)
  const [testLinkInput, setTestLinkInput] = useState('');
  const [directHostInput, setDirectHostInput] = useState('');
  const [runningBenchmark, setRunningBenchmark] = useState(false);
  const [benchmarkReport, setBenchmarkReport] = useState<BenchmarkReport | null>(null);
  const [benchError, setBenchError] = useState('');

  // Filtering & Sorting state
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [sortFilter, setSortFilter] = useState<SortFilter>('recommended');

  const runningRef = useRef(false);
  runningRef.current = runningBenchmark;

  // Auto-detect current host and port if running on Iran server
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
      const host = window.location.hostname;
      if (!iranPortInput && p) {
        setIranPortInput(p);
      }
      if (!iranAddrInput && host && host !== 'localhost' && host !== '127.0.0.1') {
        setIranAddrInput(host);
      }
    }

    const fetchLatest = async () => {
      // Never overwrite when a benchmark test is actively running
      if (runningRef.current) return;
      try {
        const latest = await api.getLatestBenchmarkReport();
        if (latest && latest.results && latest.results.length > 0 && !runningRef.current) {
          setBenchmarkReport(latest);
        }
      } catch {
        // No report stored yet
      }
    };

    fetchLatest();
    const interval = setInterval(fetchLatest, 4000);
    return () => clearInterval(interval);
  }, []);

  // Generate Token (for Server Iran)
  const handleGenerateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingToken(true);
    try {
      const port = parseInt(iranPortInput, 10) || 0;
      const res = await api.createBenchmarkToken(iranAddrInput.trim(), port);
      setGeneratedLink(res.link);
    } catch (err: any) {
      alert(err.message || 'خطا در تولید پیوند سنجش');
    } finally {
      setGeneratingToken(false);
    }
  };

  const handleCopyLink = () => {
    if (!generatedLink) return;
    navigator.clipboard.writeText(generatedLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Run Benchmark (on Server Kharej)
  const handleRunBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    const inputVal = (testLinkInput || directHostInput).trim();
    if (!inputVal) {
      setBenchError('لطفاً پیوند سنجش (zb-test://) یا آدرس IP سرور ایران را وارد کنید.');
      return;
    }

    setRunningBenchmark(true);
    setBenchError('');

    try {
      let link: string | undefined = undefined;
      let targetHost: string | undefined = undefined;
      let targetPort: number | undefined = undefined;

      if (inputVal.startsWith('zb-test://')) {
        link = inputVal;
      } else {
        if (inputVal.includes(':')) {
          const parts = inputVal.split(':');
          targetHost = parts[0];
          targetPort = parseInt(parts[1], 10);
        } else {
          targetHost = inputVal;
          targetPort = 8443;
        }
      }

      const report = await api.runBenchmark({
        link,
        target_host: targetHost,
        target_port: targetPort,
      });
      setBenchmarkReport(report);
    } catch (err: any) {
      setBenchError(err.message || 'خطا در اجرای تست سنجش پروتکل‌ها');
    } finally {
      setRunningBenchmark(false);
    }
  };

  const getGradeBadge = (grade: string) => {
    switch (grade) {
      case 'A+':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
      case 'A':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
      case 'B':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
      case 'C':
        return 'bg-orange-500/20 text-orange-400 border-orange-500/40';
      case 'F':
      default:
        return 'bg-rose-500/20 text-rose-400 border-rose-500/40';
    }
  };

  // Protocol categorization
  const isAntiDpi = (m: string) =>
    ['rathole-noise', 'rathole-tls', 'tls-rev', 'ws-cdn', 'ss-aead', 'nginx-ws-decoy', 'amneziawg', 'backhaul', 'packet', 'backpack'].includes(m);
  const isTcp = (m: string) =>
    ['rathole-tcp', 'rathole-ws', 'rathole', 'backhaul', 'gost-grpc'].includes(m);
  const isUdp = (m: string) =>
    ['udp-aead', 'rudp-fec', 'amneziawg', 'wireguard', 'packet', 'backpack', 'kcp-fec', 'gost-quic'].includes(m);
  const isKernel = (m: string) =>
    ['vxlan', 'gre', '6to4', 'ipip', 'eoip', 'xfrm-ipsec', 'sit', '6to4-gre', 'ip6gre', 'ipip6', 'ip6ip6', 'fou-gre', 'gue-ipip', 'ecmp-lanes', 'gretap', 'ip6gretap'].includes(m);

  // Filtered and sorted results
  const getFilteredResults = (results: BenchmarkProtocolResult[]) => {
    let list = [...results];

    // Direction filter
    if (directionFilter !== 'all') {
      list = list.filter((r) => r.direction === directionFilter);
    }

    // Category filter
    if (categoryFilter === 'anti-dpi') {
      list = list.filter((r) => isAntiDpi(r.method));
    } else if (categoryFilter === 'tcp') {
      list = list.filter((r) => isTcp(r.method));
    } else if (categoryFilter === 'udp') {
      list = list.filter((r) => isUdp(r.method));
    } else if (categoryFilter === 'kernel') {
      list = list.filter((r) => isKernel(r.method));
    }

    // Sorting
    if (sortFilter === 'latency') {
      list.sort((a, b) => {
        if (a.status === 'blocked' || a.status === 'failed') return 1;
        if (b.status === 'blocked' || b.status === 'failed') return -1;
        return a.latency_ms - b.latency_ms;
      });
    } else if (sortFilter === 'speed') {
      list.sort((a, b) => {
        if (a.status === 'blocked' || a.status === 'failed') return 1;
        if (b.status === 'blocked' || b.status === 'failed') return -1;
        return b.speed_mbps - a.speed_mbps;
      });
    } else if (sortFilter === 'loss') {
      list.sort((a, b) => {
        if (a.status === 'blocked' || a.status === 'failed') return 1;
        if (b.status === 'blocked' || b.status === 'failed') return -1;
        return a.loss_percent - b.loss_percent;
      });
    }

    return list;
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-[#131e36] to-slate-900 border border-slate-800 p-6 rounded-2xl shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Zap className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-100">سنجش و تست هماهنگ پروتکل‌ها (Benchmark)</h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
            سنجش زنده و همزمان تمامی پروتکل‌ها (مستقیم و معکوس) بین سرور ایران و خارج از نظر پینگ، پکت‌لاس، فیلترینگ و سرعت، جهت انتخاب هوشمند بهترین نوع تانل.
          </p>
        </div>

        {/* Role switch tabs */}
        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setRoleTab('kharej')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              roleTab === 'kharej'
                ? 'bg-cyan-600 text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور خارج (تولید تست)
          </button>
          <button
            type="button"
            onClick={() => setRoleTab('iran')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              roleTab === 'iran'
                ? 'bg-emerald-600 text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور ایران (تولید پیوند)
          </button>
        </div>
      </div>

      {/* Role View: Iran Server */}
      {roleTab === 'iran' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm dark:shadow-xl space-y-5">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                <span>مرحله ۱: دریافت پیوند سنجش از سرور ایران</span>
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                تنظیمات سرور ایران را تایید کرده و پیوند سنجش را کپی کنید تا در وب پنل سرور خارج وارد نمایید.
              </p>
            </div>

            <form onSubmit={handleGenerateToken} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    آدرس آی‌پی عمومی یا دامنه سرور ایران (خالی = تشخیص خودکار)
                  </label>
                  <input
                    type="text"
                    placeholder="مثال: 198.51.100.25 یا my-server.com"
                    value={iranAddrInput}
                    onChange={(e) => setIranAddrInput(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    پورت وب پنل سرور
                  </label>
                  <input
                    type="number"
                    placeholder="8443"
                    value={iranPortInput}
                    onChange={(e) => setIranPortInput(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={generatingToken}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-md shadow-emerald-900/30 disabled:opacity-50"
                >
                  {generatingToken ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                  <span>تولید پیوند سنجش (zb-test://)</span>
                </button>
              </div>
            </form>

            {/* Generated Link Display */}
            {generatedLink && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-emerald-500/30 space-y-3 animate-in fade-in">
                <label className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 block">
                  پیوند سنجش اختصاصی تولید شد (اعتبار: ۳۰ دقیقه):
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={generatedLink}
                    className="flex-1 bg-white dark:bg-black/60 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono text-emerald-700 dark:text-emerald-300 select-all outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="shrink-0 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow"
                  >
                    {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedLink ? 'کپی شد!' : 'کپی پیوند'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  این پیوند را در سرور خارج (تب «سرور خارج») وارد کرده و دکمه شروع تست را بزنید. نتایج به صورت خودکار به همین صفحه بازمی‌گردد.
                </p>
              </div>
            )}
          </div>

          {/* Quick Create Tunnel Prompt on Server Iran if report exists */}
          {benchmarkReport && benchmarkReport.best_method && (
            <div className="p-5 rounded-2xl bg-emerald-50/70 dark:bg-gradient-to-r dark:from-emerald-950/40 dark:via-[#0f172a] dark:to-emerald-950/30 border border-emerald-500/30 dark:border-emerald-500/40 shadow-sm dark:shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">گزارش سنجش دریافت شده از سرور خارج</span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
                  بهترین پروتکل ارزیابی‌شده:{' '}
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">{benchmarkReport.best_method.toUpperCase()}</span>{' '}
                  <span className="font-sans text-slate-600 dark:text-slate-300">
                    ({benchmarkReport.best_direction === 'reverse' ? 'معکوس / Reverse' : 'مستقیم / Direct'})
                  </span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  سرور خارج این پروتکل را به عنوان پایدارترین مسیر ضد فیلتر و پرسرعت شناسایی کرد.
                </p>
              </div>

              {onSelectForTunnel && (
                <button
                  type="button"
                  onClick={() => onSelectForTunnel(
                    benchmarkReport.best_method,
                    benchmarkReport.best_direction,
                    benchmarkReport.kharej_addr || benchmarkReport.iran_addr,
                    'iran'
                  )}
                  className="shrink-0 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-md shadow-emerald-900/30"
                >
                  <Plus className="w-4 h-4" />
                  <span>ساخت سریع تانل با این پروتکل روی سرور ایران</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Role View: Kharej Server */}
      {roleTab === 'kharej' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm dark:shadow-xl space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
              <span>مرحله ۲: شروع تست هماهنگ و سنجش پروتکل‌ها</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              پیوند سنجش دریافتی از سرور ایران (`zb-test://...`) یا آدرس مستقیم IP:Port را وارد کنید.
            </p>
          </div>

          <form onSubmit={handleRunBenchmark} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                پیوند سنجش سرور ایران (zb-test://...) یا IP:Port
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="zb-test://ey... یا 198.51.100.25:8443"
                value={testLinkInput}
                onChange={(e) => setTestLinkInput(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500">
                سنجش شامل تاخیر واقعی، جیتر، پکت‌لاس، عبور از فیلترینگ DPI و تست انفجار پهنای باند است.
              </span>

              <button
                type="submit"
                disabled={runningBenchmark}
                className="px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-md shadow-cyan-900/30 disabled:opacity-50"
              >
                {runningBenchmark ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span>{runningBenchmark ? 'در حال اجرای سنجش...' : 'شروع سنجش پروتکل‌ها'}</span>
              </button>
            </div>

            {benchError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-500 dark:text-rose-400 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{benchError}</span>
              </div>
            )}
          </form>

          {/* Active Live Testing Status - replaces old results during benchmark */}
          {runningBenchmark && (
            <div className="p-8 text-center bg-slate-50 dark:bg-gradient-to-b dark:from-[#131e36] dark:to-[#090d16] border border-cyan-500/40 rounded-2xl space-y-4 shadow-sm dark:shadow-2xl relative overflow-hidden">
              <div className="absolute inset-0 bg-cyan-500/5 animate-pulse" />
              <div className="relative">
                <div className="w-16 h-16 rounded-full bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center mx-auto text-cyan-500 dark:text-cyan-400">
                  <RefreshCw className="w-8 h-8 animate-spin" />
                </div>
              </div>
              <div className="relative space-y-1.5 max-w-md mx-auto">
                <h5 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-500 dark:text-cyan-400 animate-pulse" />
                  <span>در حال انجام سنجش زنده بین دو سرور...</span>
                </h5>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  پروب بلادرنگ ۳۲ مسیر ارتباطی (معکوس و مستقیم)، اندازه‌گیری دقیق پینگ و جیتر، بررسی فیلترینگ هوشمند DPI، و تست انفجار پهنای باند موازی.
                </p>
                <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-cyan-600 dark:text-cyan-300 font-mono">
                  <span className="inline-block w-2 h-2 rounded-full bg-cyan-500 animate-ping" />
                  <span>نتایج به محض اتمام به صورت زنده نمایش داده خواهند شد...</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Benchmark Results Display - only when NOT currently executing a test */}
      {!runningBenchmark && benchmarkReport && benchmarkReport.results && benchmarkReport.results.length > 0 && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {/* Report Summary Card */}
          <div className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
            benchmarkReport.best_method
              ? 'bg-slate-50 dark:bg-gradient-to-r dark:from-emerald-950/40 dark:via-slate-900 dark:to-cyan-950/40 border-slate-200 dark:border-emerald-500/30 shadow-sm'
              : 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-500/30'
          }`}>
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                benchmarkReport.best_method
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 dark:text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-500 dark:text-rose-400'
              }`}>
                {benchmarkReport.best_method ? <Sparkles className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  {benchmarkReport.best_method ? 'بهترین پروتکل پیشنهادی برای این دو سرور:' : 'نتیجه ارزیابی اتصال:'}
                </span>
                {benchmarkReport.best_method ? (
                  <h4 className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-sans">
                    <span className="font-mono">{benchmarkReport.best_method.toUpperCase()}</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      ({benchmarkReport.best_direction === 'reverse' ? 'معکوس / Reverse' : 'مستقیم / Direct'})
                    </span>
                  </h4>
                ) : (
                  <h4 className="text-sm font-bold text-rose-600 dark:text-rose-400 font-sans">
                    عدم برقراری ارتباط (سرور مقابل روی پورت مشخص‌شده پاسخ نداد)
                  </h4>
                )}
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs font-sans text-slate-600 dark:text-slate-300">
              <div>
                <span className="text-slate-500 block text-[10px]">سرور مقصد:</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{benchmarkReport.iran_addr}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">زمان سنجش:</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{benchmarkReport.duration_ms} ms</span>
              </div>
            </div>
          </div>

          {/* Filtering and Sorting Toolbar */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 ml-2">
                <Filter className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
                <span>جهت:</span>
              </div>
              {(['all', 'reverse', 'direct'] as DirectionFilter[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirectionFilter(d)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    directionFilter === d
                      ? 'bg-cyan-600 text-white font-bold shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-transparent'
                  }`}
                >
                  {d === 'all' ? 'همه جهت‌ها' : d === 'reverse' ? 'معکوس (Reverse)' : 'مستقیم (Direct)'}
                </button>
              ))}

              <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1 hidden sm:block" />

              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 ml-1">
                <span>دسته:</span>
              </div>
              {(['all', 'anti-dpi', 'tcp', 'udp', 'kernel'] as CategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    categoryFilter === cat
                      ? 'bg-emerald-600 text-white font-bold shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-transparent'
                  }`}
                >
                  {cat === 'all'
                    ? 'همه'
                    : cat === 'anti-dpi'
                    ? '🛡️ ضد DPI'
                    : cat === 'tcp'
                    ? '⚡ TCP'
                    : cat === 'udp'
                    ? '🎮 UDP'
                    : '🏢 کرنل'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs w-full md:w-auto justify-end">
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <ArrowUpDown className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span>سورت:</span>
              </div>
              <select
                value={sortFilter}
                onChange={(e) => setSortFilter(e.target.value as SortFilter)}
                className="bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-cyan-500"
              >
                <option value="recommended">امتیاز پیشنهادی سیستم</option>
                <option value="latency">کمترین پینگ (Latency)</option>
                <option value="speed">بیشترین سرعت (Speed)</option>
                <option value="loss">کمترین پکت‌لاس (Loss)</option>
              </select>
            </div>
          </div>

          {/* Protocol Comparison Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] shadow-sm">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-3.5">امتیاز</th>
                  <th className="py-3 px-3.5">پروتکل حامل</th>
                  <th className="py-3 px-3.5">جهت اتصال</th>
                  <th className="py-3 px-3.5">پینگ (Latency)</th>
                  <th className="py-3 px-3.5">جیتر (Jitter)</th>
                  <th className="py-3 px-3.5">پکت‌لاس</th>
                  <th className="py-3 px-3.5">سرعت تخمینی</th>
                  <th className="py-3 px-3.5">تحلیل و پیشنهاد</th>
                  <th className="py-3 px-3.5 text-center">اقدام</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
                {getFilteredResults(benchmarkReport.results).map((r, idx) => {
                  const isBest = r.method === benchmarkReport.best_method && r.direction === benchmarkReport.best_direction;
                  return (
                    <tr
                      key={idx}
                      className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        isBest ? 'bg-emerald-500/10' : ''
                      }`}
                    >
                      <td className="py-3 px-3.5">
                        <span className={`px-2 py-0.5 rounded-md font-bold text-xs border font-mono ${getGradeBadge(r.grade)}`}>
                          {r.grade}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 font-bold text-slate-900 dark:text-slate-100 font-sans">
                        <div className="flex items-center gap-1.5">
                          {isBest && <Sparkles className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />}
                          <span>{r.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3.5 text-slate-500 dark:text-slate-400 font-sans text-xs">
                        {r.direction === 'reverse' ? 'معکوس (Reverse)' : 'مستقیم (Direct)'}
                      </td>
                      <td className="py-3 px-3.5 text-slate-800 dark:text-slate-200">
                        {r.status === 'blocked' || r.status === 'failed' ? (
                          <span className="text-rose-500 dark:text-rose-400 font-sans font-bold">
                            {r.status === 'failed' ? 'خطای پیش‌نیاز' : 'مسدود'}
                          </span>
                        ) : (
                          <span className="font-mono">{r.latency_ms} ms</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-slate-500 dark:text-slate-400 font-mono">
                        {r.status === 'blocked' || r.status === 'failed' ? '-' : `${r.jitter_ms} ms`}
                      </td>
                      <td className="py-3 px-3.5 font-mono">
                        {r.status === 'blocked' || r.status === 'failed' ? (
                          <span className="text-rose-500 dark:text-rose-400">100%</span>
                        ) : (
                          <span className={r.loss_percent > 2 ? 'text-amber-500 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                            {r.loss_percent}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-semibold text-cyan-600 dark:text-cyan-400 font-mono">
                        {r.status === 'blocked' || r.status === 'failed' ? '-' : (
                          r.speed_mbps >= 1000 
                            ? `${(r.speed_mbps / 1000).toFixed(2)} Gbps` 
                            : `${r.speed_mbps.toFixed(0)} Mbps`
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-sans text-slate-700 dark:text-slate-300 text-xs max-w-xs leading-relaxed">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{r.recommendation}</div>
                        {r.detail && (
                          <div className={`text-xs font-sans mt-1 px-2.5 py-1 rounded-lg border leading-relaxed ${
                            r.status === 'blocked' || r.status === 'failed'
                              ? 'text-rose-500 dark:text-rose-400 bg-rose-500/10 border-rose-500/20'
                              : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/60'
                          }`}>
                            {r.detail}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-center font-sans">
                        {onSelectForTunnel && r.status !== 'blocked' && r.status !== 'failed' ? (
                          <button
                            type="button"
                            onClick={() => onSelectForTunnel(r.method, r.direction, benchmarkReport.iran_addr, roleTab)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 mx-auto transition-all ${
                              isBest
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-900/30'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>ایجاد تانل</span>
                          </button>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600 text-[11px]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
