import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Activity, ShieldAlert, Network, ArrowRight, Gauge, CheckCircle2, XCircle, Play, Square, Trash2, RefreshCw, Clock, Zap } from 'lucide-react';
import { PMTUResult, TCPResult, TracerouteHop, BanReport, ConntrackStats, SoakResult, Method } from '../types';
import { BenchmarkTester } from '../components/BenchmarkTester';

interface DiagnosticsPageProps {
  onSelectForTunnel?: (method: string, direction: string, remoteIP: string, role?: string) => void;
}

export const DiagnosticsPage: React.FC<DiagnosticsPageProps> = ({ onSelectForTunnel }) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'benchmark' | 'pmtu' | 'tcp' | 'traceroute' | 'ban' | 'conntrack' | 'soak'>('benchmark');

  // Diagnostic states
  const [target, setTarget] = useState('1.1.1.1');
  const [tcpTarget, setTcpTarget] = useState('1.1.1.1:443');
  const [peerIP, setPeerIP] = useState('10.88.1.1');

  const [loading, setLoading] = useState(false);
  const [pmtuResult, setPmtuResult] = useState<PMTUResult | null>(null);
  const [tcpResult, setTcpResult] = useState<TCPResult | null>(null);
  const [traceHops, setTraceHops] = useState<TracerouteHop[]>([]);
  const [banReport, setBanReport] = useState<BanReport | null>(null);
  const [conntrack, setConntrack] = useState<ConntrackStats | null>(null);

  // Soak states
  const [soakResults, setSoakResults] = useState<SoakResult[]>([]);
  const [soakMethod, setSoakMethod] = useState<Method>('tls-rev');
  const [soakTarget, setSoakTarget] = useState('127.0.0.1');
  const [soakPort, setSoakPort] = useState(8443);
  const [soakDuration, setSoakDuration] = useState(3600);
  const [soakInterval, setSoakInterval] = useState(5);
  const [soakNotes, setSoakNotes] = useState('');
  const [soakStarting, setSoakStarting] = useState(false);

  const runPMTU = async () => {
    setLoading(true);
    setPmtuResult(null);
    try {
      const res = await api.checkPMTU(target);
      setPmtuResult(res);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runTCP = async () => {
    setLoading(true);
    setTcpResult(null);
    try {
      const res = await api.checkTCP(tcpTarget);
      setTcpResult(res);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runTraceroute = async () => {
    setLoading(true);
    setTraceHops([]);
    try {
      const res = await api.runTraceroute(target);
      setTraceHops(res);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runBanCheck = async () => {
    setLoading(true);
    setBanReport(null);
    try {
      const res = await api.checkBan(peerIP);
      setBanReport(res);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadConntrack = async () => {
    setLoading(true);
    try {
      const res = await api.getConntrack();
      setConntrack(res);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadSoakResults = async () => {
    try {
      const res = await api.listSoak();
      setSoakResults(Array.isArray(res) ? res : []);
    } catch (err: any) {
      console.error('Failed to load soak results', err);
    }
  };

  useEffect(() => {
    if (activeTab === 'soak') {
      loadSoakResults();
      const interval = setInterval(loadSoakResults, 3000);
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  const handleStartSoak = async (e: React.FormEvent) => {
    e.preventDefault();
    setSoakStarting(true);
    try {
      await api.startSoak({
        method: soakMethod,
        target_host: soakTarget,
        port: Number(soakPort),
        duration_sec: Number(soakDuration),
        probe_interval_sec: Number(soakInterval),
        notes: soakNotes,
      });
      setSoakNotes('');
      await loadSoakResults();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSoakStarting(false);
    }
  };

  const handleStopSoak = async (id: number) => {
    try {
      await api.stopSoak(id);
      await loadSoakResults();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDeleteSoak = async (id: number) => {
    if (!confirm('آیا از حذف این نتیجه تست اطمینان دارید؟')) return;
    try {
      await api.deleteSoak(id);
      await loadSoakResults();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyan-500 dark:text-cyan-400" />
          <span>{t.diagnostics}</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          مجموعه ابزارهای تشخیصی برای یافتن MTU بهینه، تست مسیر، پایش کانترکت، تست تاب‌آوری و کشف بن فایروال.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: 'benchmark', label: 'سنجش و تست هماهنگ (Benchmark)', isSpecial: true },
          { id: 'pmtu', label: t.pmtuSearch },
          { id: 'tcp', label: t.tcpCheck },
          { id: 'traceroute', label: t.traceroute },
          { id: 'ban', label: t.banDetector },
          { id: 'conntrack', label: t.conntrack },
          { id: 'soak', label: t.soakTest },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
              activeTab === tab.id
                ? tab.isSpecial
                  ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 shadow-sm'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 shadow-sm'
                : tab.isSpecial
                  ? 'text-amber-600 dark:text-amber-400/80 hover:text-amber-700 dark:hover:text-amber-300 bg-amber-500/10 border border-amber-500/20'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-800 border border-slate-200 dark:border-transparent'
            }`}
          >
            {tab.isSpecial && <Zap className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Benchmark Tool */}
      {activeTab === 'benchmark' && (
        <BenchmarkTester onSelectForTunnel={onSelectForTunnel} />
      )}

      {/* PMTU Tool */}
      {activeTab === 'pmtu' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl max-w-xl space-y-4 shadow-sm dark:shadow-xl">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.pmtuSearch}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جستجوی باینری برای کشف حداکثر سایز پکت (MTU) بدون تکه‌تکه شدن (Don't Fragment) در طول مسیر اینترنت.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="1.1.1.1"
              className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
            <button
              onClick={runPMTU}
              disabled={loading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-900/30"
            >
              {loading ? 'در حال تست...' : t.runTest}
            </button>
          </div>

          {pmtuResult && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-center space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">حداکثر MTU بدون تکه‌تکه‌شدگی:</span>
              <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">{pmtuResult.mtu} بایت</div>
            </div>
          )}
        </div>
      )}

      {/* TCP Check Tool */}
      {activeTab === 'tcp' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl max-w-xl space-y-4 shadow-sm dark:shadow-xl">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.tcpCheck}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            بررسی دسترسی‌پذیری و زمان تاخیر اتصال به آدرس و پورت مورد نظر.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={tcpTarget}
              onChange={(e) => setTcpTarget(e.target.value)}
              placeholder="1.1.1.1:443"
              className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
            <button
              onClick={runTCP}
              disabled={loading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-900/30"
            >
              {loading ? 'در حال بررسی...' : t.runTest}
            </button>
          </div>

          {tcpResult && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {tcpResult.success ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-500 dark:text-rose-400" />
                )}
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {tcpResult.success ? 'اتصال موفق' : 'اتصال ناموفق: ' + tcpResult.error}
                </span>
              </div>
              <span className="text-xs font-mono text-cyan-600 dark:text-cyan-400">
                {(tcpResult.latency / 1e6).toFixed(1)} ms
              </span>
            </div>
          )}
        </div>
      )}

      {/* Traceroute Tool */}
      {activeTab === 'traceroute' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-xl">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.traceroute}</h3>
          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="8.8.8.8"
              className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
            <button
              onClick={runTraceroute}
              disabled={loading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-900/30"
            >
              {loading ? 'در حال ردیابی...' : t.runTest}
            </button>
          </div>

          {traceHops.length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-right text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="pb-2 px-3">TTL</th>
                    <th className="pb-2 px-3">هاپ / سرور</th>
                    <th className="pb-2 px-3">تاخیر</th>
                    <th className="pb-2 px-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/40">
                  {traceHops.map((h) => (
                    <tr key={h.ttl} className="text-slate-800 dark:text-slate-200">
                      <td className="py-2 px-3">{h.ttl}</td>
                      <td className="py-2 px-3 text-cyan-600 dark:text-cyan-400 font-semibold">{h.host}</td>
                      <td className="py-2 px-3">{(h.latency / 1e6).toFixed(1)} ms</td>
                      <td className="py-2 px-3">
                        {h.reached ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">رسید به مقصد</span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">در مسیر</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Ban Detector Tool */}
      {activeTab === 'ban' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl max-w-xl space-y-4 shadow-sm dark:shadow-xl">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.banDetector}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            بررسی اینکه آیا قوانین فایروال سرور (توسط fail2ban یا محدودیت اتصالات) IP تانل را بلاک کرده‌اند یا خیر.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={peerIP}
              onChange={(e) => setPeerIP(e.target.value)}
              placeholder="10.88.1.1"
              className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
            />
            <button
              onClick={runBanCheck}
              disabled={loading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-900/30"
            >
              {loading ? 'در حال بررسی فایروال...' : t.runTest}
            </button>
          </div>

          {banReport && (
            <div className={`p-4 rounded-xl border ${
              banReport.banned 
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300' 
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
            }`}>
              <div className="flex items-center gap-2 font-bold text-sm mb-1">
                {banReport.banned ? <ShieldAlert className="w-5 h-5 text-rose-500 dark:text-rose-400" /> : <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
                <span>{banReport.banned ? 'آدرس در فایروال مسدود شده است!' : 'هیچ قانونی این IP را مسدود نکرده است.'}</span>
              </div>
              {banReport.reason && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{banReport.reason}</p>}
              {banReport.matched_rules && banReport.matched_rules.length > 0 && (
                <div className="mt-2 space-y-1 font-mono text-[11px] bg-slate-100 dark:bg-black/40 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  {banReport.matched_rules.map((r, i) => (
                    <div key={i}>• {r}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Conntrack Saturation Tool */}
      {activeTab === 'conntrack' && (
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl max-w-xl space-y-4 shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t.conntrack}</h3>
            <button
              onClick={loadConntrack}
              disabled={loading}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-[#131e36] dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
            >
              {loading ? 'در حال دریافت...' : 'بروزرسانی آمار'}
            </button>
          </div>

          {conntrack ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>تعداد اتصالات فعال: {conntrack.count.toLocaleString()}</span>
                <span>حداکثر مجاز (Max): {conntrack.max.toLocaleString()}</span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full transition-all"
                  style={{ width: `${Math.min(conntrack.usage_percent, 100)}%` }}
                ></div>
              </div>

              <div className="text-center font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {conntrack.usage_percent.toFixed(2)}% اشغال جدول Conntrack
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">دکمه «بروزرسانی آمار» را برای مشاهده وضعیت جدول بزنید.</p>
          )}
        </div>
      )}

      {/* Soak Test Tool */}
      {activeTab === 'soak' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Clock className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
                  <span>{t.soakTest}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t.soakDesc}
                </p>
              </div>
              <button
                onClick={loadSoakResults}
                className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-[#131e36] dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl transition-all"
                title="تازه سازی نتایج"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartSoak} className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">{t.protocol} / {t.mode}</label>
                <select
                  value={soakMethod}
                  onChange={(e) => setSoakMethod(e.target.value as Method)}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                >
                  <option value="tls-rev">tls-rev (TLS 1.3)</option>
                  <option value="udp-aead">udp-aead (UDP)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">{t.targetHost}</label>
                <input
                  type="text"
                  value={soakTarget}
                  onChange={(e) => setSoakTarget(e.target.value)}
                  placeholder="127.0.0.1"
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">پورت مقصد</label>
                <input
                  type="number"
                  value={soakPort}
                  onChange={(e) => setSoakPort(Number(e.target.value))}
                  placeholder="8443"
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">{t.durationSec}</label>
                <select
                  value={soakDuration}
                  onChange={(e) => setSoakDuration(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                >
                  <option value={1800}>30 دقیقه (1800s)</option>
                  <option value={3600}>1 ساعت (3600s)</option>
                  <option value={21600}>6 ساعت (21600s)</option>
                  <option value={86400}>24 ساعت (86400s)</option>
                  <option value={0}>نامحدود (دستی)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">توضیحات / یادداشت</label>
                <input
                  type="text"
                  value={soakNotes}
                  onChange={(e) => setSoakNotes(e.target.value)}
                  placeholder="مثلا پورت همراه اول"
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={soakStarting}
                  className="w-full h-[34px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-emerald-900/30"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{soakStarting ? 'در حال ثبت...' : t.startSoak}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Results Table */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-xl">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">نتایج و تاریخچه تست‌های تاب‌آوری</h4>
            {soakResults.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">هنوز هیچ تست تاب‌آوری ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="pb-2.5 px-3">#</th>
                      <th className="pb-2.5 px-3">{t.protocol}</th>
                      <th className="pb-2.5 px-3">پورت</th>
                      <th className="pb-2.5 px-3">زمان شروع</th>
                      <th className="pb-2.5 px-3">وضعیت</th>
                      <th className="pb-2.5 px-3">{t.deathReason}</th>
                      <th className="pb-2.5 px-3">یادداشت</th>
                      <th className="pb-2.5 px-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/40">
                    {soakResults.map((s) => (
                      <tr key={s.id} className="text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400">{s.id}</td>
                        <td className="py-3 px-3 font-semibold text-cyan-600 dark:text-cyan-400">{s.method}</td>
                        <td className="py-3 px-3 text-emerald-600 dark:text-emerald-400">{s.port}</td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                          {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </td>
                        <td className="py-3 px-3">
                          {s.is_active || (!s.ended_at && !s.death_reason) ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                              {t.active}
                            </span>
                          ) : s.death_reason?.includes('survived') ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                              {t.survived}
                            </span>
                          ) : s.death_reason?.includes('stopped') ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                              {t.stopped}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20">
                              {t.failed}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400 max-w-xs truncate" title={s.death_reason || ''}>
                          {s.death_reason || (s.is_active ? 'در حال پایش مستمر...' : '-')}
                        </td>
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400">{s.notes || '-'}</td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {(s.is_active || (!s.ended_at && !s.death_reason)) && (
                              <button
                                onClick={() => handleStopSoak(s.id)}
                                className="p-1.5 text-amber-500 dark:text-amber-400 hover:bg-amber-500/10 rounded-lg transition-all"
                                title={t.stopSoak}
                              >
                                <Square className="w-3.5 h-3.5 fill-current" />
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteSoak(s.id)}
                              className="p-1.5 text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-all"
                              title="حذف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
