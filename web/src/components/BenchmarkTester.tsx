import React, { useState } from 'react';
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
  Plus
} from 'lucide-react';

interface BenchmarkTesterProps {
  onSelectForTunnel?: (method: string, direction: string, remoteIP: string, role?: string) => void;
}

export const BenchmarkTester: React.FC<BenchmarkTesterProps> = ({ onSelectForTunnel }) => {
  const { t } = useLanguage();
  const [roleTab, setRoleTab] = useState<'kharej' | 'iran'>('kharej');

  // Iran state (token generation)
  const [iranAddrInput, setIranAddrInput] = useState('');
  const [iranPortInput, setIranPortInput] = useState('');
  const [generatingToken, setGeneratingToken] = useState(false);
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Auto-detect current host and port if running on Iran server
  React.useEffect(() => {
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

    // Load any synchronized benchmark report from store and periodically poll for updates
    const fetchLatest = async () => {
      try {
        const latest = await api.getLatestBenchmarkReport();
        if (latest && latest.results && latest.results.length > 0) {
          setBenchmarkReport(latest);
        }
      } catch {
        // No report stored yet
      }
    };
    fetchLatest();
    const interval = setInterval(fetchLatest, 3000);
    return () => clearInterval(interval);
  }, []);

  // Kharej state (running benchmark)
  const [testLinkInput, setTestLinkInput] = useState('');
  const [directHostInput, setDirectHostInput] = useState('');
  const [runningBenchmark, setRunningBenchmark] = useState(false);
  const [benchmarkReport, setBenchmarkReport] = useState<BenchmarkReport | null>(null);
  const [benchError, setBenchError] = useState('');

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
    setBenchmarkReport(null);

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
                ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور خارج (اجرای تست)
          </button>
          <button
            type="button"
            onClick={() => setRoleTab('iran')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              roleTab === 'iran'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور ایران (تولید لینک)
          </button>
        </div>
      </div>

      {/* Role View: Iran Server */}
      {roleTab === 'iran' && (
        <div className="bg-[#0f172a] border border-slate-800 p-6 rounded-2xl shadow-xl space-y-5">
          <div className="border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              <span>مرحله ۱: دریافت پیوند سنجش از سرور ایران</span>
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              تنظیمات سرور ایران را تایید کرده و پیوند سنجش را کپی کنید تا در وب پنل سرور خارج وارد نمایید.
            </p>
          </div>

          <form onSubmit={handleGenerateToken} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  آدرس آی‌پی عمومی یا دامنه سرور ایران (خالی = تشخیص خودکار)
                </label>
                <input
                  type="text"
                  placeholder="مثال: 198.51.100.25 یا my-server.com"
                  value={iranAddrInput}
                  onChange={(e) => setIranAddrInput(e.target.value)}
                  className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  پورت وب پنل سرور
                </label>
                <input
                  type="number"
                  placeholder="8443"
                  value={iranPortInput}
                  onChange={(e) => setIranPortInput(e.target.value)}
                  className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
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
            <div className="p-4 rounded-xl bg-[#131e36] border border-emerald-500/30 space-y-3 animate-in fade-in">
              <label className="text-xs font-semibold text-emerald-300 block">
                پیوند سنجش اختصاصی تولید شد (اعتبار: ۳۰ دقیقه):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  dir="ltr"
                  value={generatedLink}
                  className="flex-1 bg-black/60 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono text-emerald-300 select-all outline-none"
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
              <p className="text-[11px] text-slate-400">
                این پیوند را در سرور خارج (تب «سرور خارج») وارد کرده و دکمه شروع تست را بزنید.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Role View: Kharej Server */}
      {roleTab === 'kharej' && (
        <div className="bg-[#0f172a] border border-slate-800 p-6 rounded-2xl shadow-xl space-y-6">
          <div className="border-b border-slate-800 pb-3">
            <h4 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Gauge className="w-4 h-4 text-cyan-400" />
              <span>مرحله ۲: شروع تست هماهنگ و سنجش پروتکل‌ها</span>
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              پیوند سنجش دریافتی از سرور ایران (`zb-test://...`) یا آدرس مستقیم را وارد کنید.
            </p>
          </div>

          <form onSubmit={handleRunBenchmark} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                پیوند سنجش سرور ایران (zb-test://...)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="zb-test://ey..."
                value={testLinkInput}
                onChange={(e) => setTestLinkInput(e.target.value)}
                className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500">
                تست‌ها شامل پینگ، پکت‌لاس، فیلترینگ DPI، و سرعت آپلود/دانلود روی همه پروتکل‌ها است.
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
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{benchError}</span>
              </div>
            )}
          </form>

          {/* Running Spinner banner */}
          {runningBenchmark && (
            <div className="p-8 text-center bg-[#131e36]/60 border border-dashed border-cyan-500/30 rounded-2xl space-y-3 animate-pulse">
              <RefreshCw className="w-7 h-7 animate-spin text-cyan-400 mx-auto" />
              <div className="space-y-1">
                <h5 className="text-sm font-bold text-slate-100">در حال برقراری ارتباط و سنجش پروتکل‌ها...</h5>
                <p className="text-xs text-slate-400">
                  در حال تبادل پکت‌های آزمایشی، محاسبه تاخیر، جیتر و تست پهنای باند روی سرور مقابل
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Benchmark Results Display (Visible on Both Tabs) */}
      {benchmarkReport && (
        <div className="bg-[#0f172a] border border-slate-800 p-6 rounded-2xl shadow-xl space-y-5 animate-in fade-in">
          {/* Report Summary Card */}
          <div className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
            benchmarkReport.best_method
              ? 'bg-gradient-to-r from-emerald-950/40 via-slate-900 to-cyan-950/40 border-emerald-500/30'
              : 'bg-rose-950/20 border-rose-500/30'
          }`}>
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                    benchmarkReport.best_method
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                  }`}>
                    {benchmarkReport.best_method ? <Sparkles className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400 block">
                      {benchmarkReport.best_method ? 'بهترین پروتکل پیشنهادی برای این دو سرور:' : 'نتیجه ارزیابی اتصال:'}
                    </span>
                    {benchmarkReport.best_method ? (
                      <h4 className="text-sm font-bold text-emerald-400 font-mono">
                        {benchmarkReport.best_method.toUpperCase()} ({benchmarkReport.best_direction === 'reverse' ? 'معکوس / Reverse' : 'مستقیم / Direct'})
                      </h4>
                    ) : (
                      <h4 className="text-sm font-bold text-rose-400">
                        عدم برقراری ارتباط (سرور مقابل روی پورت مشخص‌شده پاسخ نداد)
                      </h4>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
                  <div>
                    <span className="text-slate-500 block text-[10px]">سرور مقصد:</span>
                    <span>{benchmarkReport.iran_addr}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px]">زمان سنجش:</span>
                    <span>{benchmarkReport.duration_ms} ms</span>
                  </div>
                </div>
              </div>

              {roleTab === 'kharej' && (
                <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 text-xs flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>نتایج سنجش به صورت خودکار به وب‌پنل سرور ایران ارسال و ذخیره شد. جهت ساخت تانل و تعریف پورت‌های فوروارد (مانند 443) به پنل سرور ایران مراجعه فرمایید.</span>
                </div>
              )}

              {/* Protocol Comparison Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-900/80 border-b border-slate-800 text-slate-400">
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
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {benchmarkReport.results.map((r, idx) => {
                      const isBest = r.method === benchmarkReport.best_method && r.direction === benchmarkReport.best_direction;
                      return (
                        <tr
                          key={idx}
                          className={`transition-colors hover:bg-slate-800/40 ${
                            isBest ? 'bg-emerald-500/5' : ''
                          }`}
                        >
                          <td className="py-3 px-3.5">
                            <span className={`px-2 py-0.5 rounded-md font-bold text-xs border ${getGradeBadge(r.grade)}`}>
                              {r.grade}
                            </span>
                          </td>
                          <td className="py-3 px-3.5 font-bold text-slate-100">
                            {r.name}
                          </td>
                          <td className="py-3 px-3.5 text-slate-400 font-sans text-[11px]">
                            {r.direction === 'reverse' ? 'معکوس (Reverse)' : 'مستقیم (Direct)'}
                          </td>
                          <td className="py-3 px-3.5 text-slate-200">
                            {r.status === 'blocked' || r.status === 'failed' ? (
                              <span className="text-rose-400 font-sans font-bold">
                                {r.status === 'failed' ? 'خطای پیش‌نیاز' : 'مسدود'}
                              </span>
                            ) : (
                              <span>{r.latency_ms} ms</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-slate-400">
                            {r.status === 'blocked' || r.status === 'failed' ? '-' : `${r.jitter_ms} ms`}
                          </td>
                          <td className="py-3 px-3.5">
                            {r.status === 'blocked' || r.status === 'failed' ? (
                              <span className="text-rose-400">100%</span>
                            ) : (
                              <span className={r.loss_percent > 2 ? 'text-amber-400' : 'text-emerald-400'}>
                                {r.loss_percent}%
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3.5 font-semibold text-cyan-400">
                            {r.status === 'blocked' || r.status === 'failed' ? '-' : (
                              r.speed_mbps >= 1000 
                                ? `${(r.speed_mbps / 1000).toFixed(2)} Gbps` 
                                : `${r.speed_mbps.toFixed(0)} Mbps`
                            )}
                          </td>
                          <td className="py-3 px-3.5 font-sans text-slate-300 text-[11px] max-w-xs leading-relaxed">
                            <div>{r.recommendation}</div>
                            {r.detail && (
                              <div className="text-[10px] text-rose-400 font-mono mt-1 bg-rose-500/10 px-2 py-1 rounded border border-rose-500/20">
                                {r.detail}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3.5 text-center font-sans">
                            {onSelectForTunnel && r.status !== 'blocked' && r.status !== 'failed' ? (
                              <button
                                type="button"
                                onClick={() => onSelectForTunnel(r.method, r.direction, benchmarkReport.iran_addr, roleTab)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 mx-auto transition-all ${
                                  isBest
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-900/30'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                                }`}
                              >
                                <Plus className="w-3 h-3" />
                                <span>ایجاد تانل</span>
                              </button>
                            ) : (
                              <span className="text-slate-600 text-xs">-</span>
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
