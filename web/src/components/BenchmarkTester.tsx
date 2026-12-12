import React, { useState, useEffect, useRef } from 'react';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { BenchmarkReport, BenchmarkProtocolResult } from '../types';
import {
  Zap,
  Play,
  Copy,
  Check,
  RefreshCw,
  Server,
  AlertTriangle,
  Gauge,
  Activity,
  Sparkles,
  Plus,
  Filter,
  ArrowUpDown
} from 'lucide-react';

interface BenchmarkTesterProps {
  onSelectForTunnel?: (method: string, direction: string, remoteIP: string, role?: string) => void;
}

type DirectionFilter = 'all' | 'reverse' | 'direct';
type CategoryFilter = 'all' | 'anti-dpi' | 'tcp' | 'udp' | 'kernel';
type SortFilter = 'recommended' | 'latency' | 'speed' | 'loss';

export const BenchmarkTester: React.FC<BenchmarkTesterProps> = ({ onSelectForTunnel }) => {
  const toast = useToast();
  const [roleTab, setRoleTab] = useState<'kharej' | 'iran'>('kharej');

  // Iran state (token generation)
  const [iranAddrInput, setIranAddrInput] = useState('');
  const [iranPortInput, setIranPortInput] = useState('');
  const [generatingToken, setGeneratingToken] = useState(false);
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Kharej state (running benchmark)
  const [testLinkInput, setTestLinkInput] = useState('');
  const [runningBenchmark, setRunningBenchmark] = useState(false);
  const [benchmarkReport, setBenchmarkReport] = useState<BenchmarkReport | null>(null);
  const [benchError, setBenchError] = useState('');

  // Filtering & Sorting state
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [sortFilter, setSortFilter] = useState<SortFilter>('recommended');

  const runningRef = useRef(false);
  runningRef.current = runningBenchmark;

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
      const host = window.location.hostname;
      if (!iranPortInput && p) setIranPortInput(p);
      if (!iranAddrInput && host && host !== 'localhost' && host !== '127.0.0.1') setIranAddrInput(host);
    }

    const fetchLatest = async () => {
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

  const handleGenerateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingToken(true);
    try {
      const port = parseInt(iranPortInput, 10) || 0;
      const res = await api.createBenchmarkToken(iranAddrInput.trim(), port);
      setGeneratedLink(res.link);
      toast.success('پیوند سنجش zb-test:// تولید شد');
    } catch (err: any) {
      toast.error(err.message || 'خطا در تولید پیوند سنجش');
    } finally {
      setGeneratingToken(false);
    }
  };

  const handleCopyLink = () => {
    if (!generatedLink) return;
    navigator.clipboard.writeText(generatedLink);
    setCopiedLink(true);
    toast.success('پیوند سنجش در کلیپ‌بورد کپی شد');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleRunBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    const inputVal = testLinkInput.trim();
    if (!inputVal) {
      setBenchError('لطفاً پیوند سنجش (zb-test://) یا آدرس IP:Port سرور ایران را وارد کنید.');
      return;
    }

    setRunningBenchmark(true);
    setBenchError('');

    try {
      let link: string | undefined;
      let targetHost: string | undefined;
      let targetPort: number | undefined;

      if (inputVal.startsWith('zb-test://')) {
        link = inputVal;
      } else if (inputVal.includes(':')) {
        const parts = inputVal.split(':');
        targetHost = parts[0];
        targetPort = parseInt(parts[1], 10);
      } else {
        targetHost = inputVal;
        targetPort = 8443;
      }

      const report = await api.runBenchmark({
        link,
        target_host: targetHost,
        target_port: targetPort,
      });
      setBenchmarkReport(report);
      toast.success('بنچمارک پروتکل‌ها با موفقیت به پایان رسید!');
    } catch (err: any) {
      setBenchError(err.message || 'خطا در اجرای تست سنجش پروتکل‌ها');
    } finally {
      setRunningBenchmark(false);
    }
  };

  const getGradeBadge = (grade: string) => {
    switch (grade) {
      case 'A+':
        return 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/40';
      case 'A':
        return 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 border-cyan-500/40';
      case 'B':
        return 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/40';
      case 'C':
        return 'bg-orange-500/20 text-orange-600 dark:text-orange-300 border-orange-500/40';
      default:
        return 'bg-rose-500/20 text-rose-600 dark:text-rose-300 border-rose-500/40';
    }
  };

  const isAntiDpi = (m: string) =>
    ['rathole-noise', 'rathole-tls', 'tls-rev', 'ws-cdn', 'ss-aead', 'nginx-ws-decoy', 'amneziawg', 'backhaul', 'packet', 'backpack'].includes(m);
  const isTcp = (m: string) => ['rathole-tcp', 'rathole-ws', 'rathole', 'backhaul', 'gost-grpc'].includes(m);
  const isUdp = (m: string) => ['udp-aead', 'rudp-fec', 'amneziawg', 'wireguard', 'packet', 'backpack', 'kcp-fec', 'gost-quic'].includes(m);
  const isKernel = (m: string) =>
    ['vxlan', 'gre', '6to4', 'ipip', 'eoip', 'xfrm-ipsec', 'sit', '6to4-gre', 'ip6gre', 'ipip6', 'ip6ip6', 'fou-gre', 'gue-ipip', 'ecmp-lanes', 'gretap', 'ip6gretap'].includes(m);

  const getFilteredResults = (results: BenchmarkProtocolResult[]) => {
    let list = [...results];
    if (directionFilter !== 'all') list = list.filter((r) => r.direction === directionFilter);
    if (categoryFilter === 'anti-dpi') list = list.filter((r) => isAntiDpi(r.method));
    else if (categoryFilter === 'tcp') list = list.filter((r) => isTcp(r.method));
    else if (categoryFilter === 'udp') list = list.filter((r) => isUdp(r.method));
    else if (categoryFilter === 'kernel') list = list.filter((r) => isKernel(r.method));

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

  const maxSpeed = benchmarkReport?.results
    ? Math.max(100, ...benchmarkReport.results.map((r) => r.speed_mbps || 0))
    : 1000;

  return (
    <div className="space-y-6">
      {/* Adaptive Hero Banner */}
      <div className="bento-card rounded-3xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute -top-16 -left-16 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-1.5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                سنجش هماهنگ پروتکل‌ها (Multi-Carrier Benchmark)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ارزیابی همزمان پینگ، جیتر، پکت‌لاس، فیلترینگ DPI و سرعت واقعی در هر دو جهت مستقیم و معکوس
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#080d1a] border border-slate-200 dark:border-slate-800 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setRoleTab('kharej')}
            className={`flex-1 md:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              roleTab === 'kharej'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            سرور خارج (اجرای تست)
          </button>
          <button
            type="button"
            onClick={() => setRoleTab('iran')}
            className={`flex-1 md:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              roleTab === 'iran'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            سرور ایران (تولید پیوند)
          </button>
        </div>
      </div>

      {/* Role: Iran */}
      {roleTab === 'iran' && (
        <div className="space-y-5">
          <div className="bento-card rounded-3xl p-6 space-y-5">
            <div className="border-b border-slate-200/80 dark:border-slate-800/80 pb-3">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-emerald-500" />
                <span>مرحله ۱: تولید توکن سنجش موقت روی سرور ایران</span>
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                پیوند تولیدشده را کپی کرده و در پنل سرور خارج وارد نمایید. نتایج به‌طور خودکار در همین صفحه ظاهر می‌شوند.
              </p>
            </div>

            <form onSubmit={handleGenerateToken} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    آی‌پی عمومی یا دامنه سرور ایران
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="198.51.100.25"
                    value={iranAddrInput}
                    onChange={(e) => setIranAddrInput(e.target.value)}
                    className="zb-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    پورت وب‌پنل
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    placeholder="8443"
                    value={iranPortInput}
                    onChange={(e) => setIranPortInput(e.target.value)}
                    className="zb-input font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button type="submit" disabled={generatingToken} className="zb-btn-primary px-6">
                  {generatingToken ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  <span>تولید پیوند سنجش (zb-test://)</span>
                </button>
              </div>
            </form>

            {generatedLink && (
              <div className="p-4 rounded-2xl bg-emerald-500/8 border border-emerald-500/30 space-y-2.5 animate-slide-up-fade">
                <label className="text-xs font-bold text-emerald-700 dark:text-emerald-300 block">
                  پیوند سنجش آماده کپی (اعتبار ۳۰ دقیقه):
                </label>
                <div className="flex items-center gap-2">
                  <input type="text" readOnly dir="ltr" value={generatedLink} className="zb-input font-mono text-emerald-700 dark:text-emerald-300 select-all" />
                  <button type="button" onClick={handleCopyLink} className="zb-btn-primary shrink-0">
                    {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedLink ? 'کپی شد!' : 'کپی پیوند'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {benchmarkReport && benchmarkReport.best_method && (
            <div className="bento-card rounded-3xl p-6 border border-emerald-500/35 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                  <span>گزارش همگام‌سازی‌شده از سرور خارج دریافت شد</span>
                </div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  برنده تست:{' '}
                  <span className="font-mono text-emerald-500">{benchmarkReport.best_method.toUpperCase()}</span>{' '}
                  <span className="text-xs font-semibold text-slate-500">
                    ({benchmarkReport.best_direction === 'reverse' ? 'معکوس / Reverse' : 'مستقیم / Direct'})
                  </span>
                </h4>
              </div>

              {onSelectForTunnel && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectForTunnel(
                      benchmarkReport.best_method,
                      benchmarkReport.best_direction,
                      benchmarkReport.kharej_addr || benchmarkReport.iran_addr,
                      'iran'
                    )
                  }
                  className="zb-btn-primary shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>ساخت سریع تانل با این پروتکل</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Role: Kharej */}
      {roleTab === 'kharej' && (
        <div className="bento-card rounded-3xl p-6 space-y-5">
          <div className="border-b border-slate-200/80 dark:border-slate-800/80 pb-3">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-500" />
              <span>مرحله ۲: اجرای پروب موازی پروتکل‌ها از سرور خارج</span>
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              پیوند دریافتی از سرور ایران (`zb-test://...`) یا آدرس مستقیم `IP:Port` را وارد نمایید.
            </p>
          </div>

          <form onSubmit={handleRunBenchmark} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                پیوند سنجش (zb-test://) یا آدرس IP:Port سرور ایران
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="zb-test://ey... or 198.51.100.25:8443"
                value={testLinkInput}
                onChange={(e) => setTestLinkInput(e.target.value)}
                className="zb-input font-mono"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                شامل تست پینگ، جیتر، دور زدن بازرسی عمیق بسته و انفجار پهنای باند.
              </span>
              <button type="submit" disabled={runningBenchmark} className="zb-btn-cyan px-6">
                {runningBenchmark ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                <span>{runningBenchmark ? 'در حال اسکن زنده...' : 'شروع سنجش پروتکل‌ها'}</span>
              </button>
            </div>

            {benchError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-2xl text-xs text-rose-500 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{benchError}</span>
              </div>
            )}
          </form>

          {runningBenchmark && (
            <div className="p-10 text-center rounded-3xl bg-slate-50 dark:bg-[#070c18] border border-cyan-500/35 space-y-4 relative overflow-hidden">
              <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                <span className="absolute inset-0 rounded-full border-2 border-cyan-500/40 animate-pulse-ring" />
                <div className="w-16 h-16 rounded-full bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-500">
                  <RefreshCw className="w-7 h-7 animate-spin" />
                </div>
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h5 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center justify-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-500 animate-pulse" />
                  <span>در حال پویش زنده ۳۲ مسیر ارتباطی...</span>
                </h5>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  سنجش مقاومت در برابر فیلترینگ DPI و اندازه‌گیری دقیق سرعت انتقال داده بین دو سرور.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Results Matrix */}
      {!runningBenchmark && benchmarkReport && benchmarkReport.results && benchmarkReport.results.length > 0 && (
        <div className="space-y-4 animate-slide-up-fade">
          {/* Winner Spotlight Card */}
          <div
            className={`bento-card rounded-3xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border ${
              benchmarkReport.best_method ? 'border-emerald-500/35' : 'border-rose-500/35'
            }`}
          >
            <div className="flex items-center gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                  benchmarkReport.best_method
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                    : 'bg-rose-500/15 border-rose-500/30 text-rose-500'
                }`}
              >
                {benchmarkReport.best_method ? <Sparkles className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  {benchmarkReport.best_method ? 'بهترین پروتکل پیشنهادی برای این خط:' : 'نتیجه ارزیابی:'}
                </span>
                {benchmarkReport.best_method ? (
                  <h4 className="text-base font-black text-emerald-600 dark:text-emerald-400">
                    <span className="font-mono">{benchmarkReport.best_method.toUpperCase()}</span>{' '}
                    <span className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                      ({benchmarkReport.best_direction === 'reverse' ? 'معکوس / Reverse' : 'مستقیم / Direct'})
                    </span>
                  </h4>
                ) : (
                  <h4 className="text-sm font-bold text-rose-500">پاسخی از سرور مقابل دریافت نشد</h4>
                )}
              </div>
            </div>

            <div className="flex items-center gap-5 text-xs font-mono" dir="ltr">
              <div>
                <span className="text-slate-400 block text-[10px]">TARGET</span>
                <span className="font-bold text-slate-900 dark:text-white">{benchmarkReport.iran_addr}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">DURATION</span>
                <span className="font-bold text-cyan-600 dark:text-cyan-400">{benchmarkReport.duration_ms} ms</span>
              </div>
            </div>
          </div>

          {/* Filter & Sort Bar */}
          <div className="bento-card rounded-2xl p-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Filter className="w-3.5 h-3.5 text-cyan-500 ml-1" />
              {(['all', 'reverse', 'direct'] as DirectionFilter[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirectionFilter(d)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                    directionFilter === d
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {d === 'all' ? 'همه جهت‌ها' : d === 'reverse' ? 'Reverse' : 'Direct'}
                </button>
              ))}

              <span className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1" />

              {(['all', 'anti-dpi', 'tcp', 'udp', 'kernel'] as CategoryFilter[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all ${
                    categoryFilter === cat
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cat === 'all' ? 'همه' : cat === 'anti-dpi' ? 'ضد DPI' : cat.toUpperCase()}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-amber-500" />
              <select
                value={sortFilter}
                onChange={(e) => setSortFilter(e.target.value as SortFilter)}
                className="zb-input py-1.5 w-auto"
              >
                <option value="recommended">امتیاز پیشنهادی</option>
                <option value="latency">کمترین پینگ</option>
                <option value="speed">بیشترین سرعت</option>
                <option value="loss">کمترین پکت‌لاس</option>
              </select>
            </div>
          </div>

          {/* Comparison Table */}
          <div className="bento-card rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-[#090f1d] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                    <th className="py-3.5 px-3.5">رتبه</th>
                    <th className="py-3.5 px-3.5">پروتکل حامل</th>
                    <th className="py-3.5 px-3.5">جهت</th>
                    <th className="py-3.5 px-3.5">پینگ / جیتر</th>
                    <th className="py-3.5 px-3.5">پکت‌لاس</th>
                    <th className="py-3.5 px-3.5">سرعت خط</th>
                    <th className="py-3.5 px-3.5">تحلیل هوشمند</th>
                    <th className="py-3.5 px-3.5 text-center">ساخت تانل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/60">
                  {getFilteredResults(benchmarkReport.results).map((r, idx) => {
                    const isBest = r.method === benchmarkReport.best_method && r.direction === benchmarkReport.best_direction;
                    const dead = r.status === 'blocked' || r.status === 'failed';
                    const speedPct = dead ? 0 : Math.max(6, Math.min(100, Math.round((r.speed_mbps / maxSpeed) * 100)));

                    return (
                      <tr
                        key={idx}
                        className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35 ${
                          isBest ? 'bg-emerald-500/[0.07]' : ''
                        }`}
                      >
                        <td className="py-3.5 px-3.5">
                          <span className={`px-2 py-0.5 rounded-lg font-black text-xs border font-mono ${getGradeBadge(r.grade)}`}>
                            {r.grade}
                          </span>
                        </td>
                        <td className="py-3.5 px-3.5 font-bold text-slate-900 dark:text-white">
                          <div className="flex items-center gap-1.5">
                            {isBest && <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                            <span>{r.name}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-3.5 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                          {r.direction === 'reverse' ? 'REVERSE' : 'DIRECT'}
                        </td>
                        <td className="py-3.5 px-3.5 font-mono" dir="ltr">
                          {dead ? (
                            <span className="text-rose-500 font-sans font-bold">
                              {r.status === 'failed' ? 'پیش‌نیاز' : 'مسدود'}
                            </span>
                          ) : (
                            <div>
                              <span className="font-bold text-slate-800 dark:text-slate-200">{r.latency_ms} ms</span>
                              <span className="text-slate-400 text-[10px] ml-1">(±{r.jitter_ms})</span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3.5 font-mono" dir="ltr">
                          {dead ? (
                            <span className="text-rose-500">100%</span>
                          ) : (
                            <span className={r.loss_percent > 2 ? 'text-amber-500 font-bold' : 'text-emerald-500 font-bold'}>
                              {r.loss_percent}%
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3.5 min-w-[130px]" dir="ltr">
                          {dead ? (
                            <span className="text-slate-400 font-mono">-</span>
                          ) : (
                            <div className="space-y-1">
                              <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400 block">
                                {r.speed_mbps >= 1000
                                  ? `${(r.speed_mbps / 1000).toFixed(2)} Gbps`
                                  : `${r.speed_mbps.toFixed(0)} Mbps`}
                              </span>
                              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400"
                                  style={{ width: `${speedPct}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3.5 max-w-xs">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{r.recommendation}</div>
                          {r.detail && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {r.detail}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3.5 text-center">
                          {onSelectForTunnel && !dead ? (
                            <button
                              type="button"
                              onClick={() => onSelectForTunnel(r.method, r.direction, benchmarkReport.iran_addr, roleTab)}
                              className={isBest ? 'zb-btn-primary py-1.5 px-3 mx-auto' : 'zb-btn-secondary py-1.5 px-3 mx-auto'}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>انتخاب</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
