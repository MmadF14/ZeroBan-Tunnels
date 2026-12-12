import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { RadialGauge } from '../components/ui/VisualWidgets';
import {
  Activity,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Play,
  Square,
  Trash2,
  RefreshCw,
  Clock,
  Zap,
  Gauge,
  Route,
  Ruler,
  Wifi
} from 'lucide-react';
import { PMTUResult, TCPResult, TracerouteHop, BanReport, ConntrackStats, SoakResult, Method } from '../types';
import { BenchmarkTester } from '../components/BenchmarkTester';

interface DiagnosticsPageProps {
  onSelectForTunnel?: (method: string, direction: string, remoteIP: string, role?: string) => void;
}

export const DiagnosticsPage: React.FC<DiagnosticsPageProps> = ({ onSelectForTunnel }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [activeTab, setActiveTab] = useState<'benchmark' | 'pmtu' | 'tcp' | 'traceroute' | 'ban' | 'conntrack' | 'soak'>('benchmark');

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
  const [soakInterval] = useState(5);
  const [soakNotes, setSoakNotes] = useState('');
  const [soakStarting, setSoakStarting] = useState(false);

  const runPMTU = async () => {
    setLoading(true);
    setPmtuResult(null);
    try {
      const res = await api.checkPMTU(target);
      setPmtuResult(res);
    } catch (err: any) {
      toast.error(err.message);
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
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const runTraceroute = async () => {
    setLoading(true);
    setTraceHops([]);
    try {
      const res = await api.runTraceroute(target);
      setTraceHops(Array.isArray(res) ? res : []);
    } catch (err: any) {
      toast.error(err.message);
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
      toast.error(err.message);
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
      toast.error(err.message);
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
    if (activeTab === 'conntrack' && !conntrack) {
      loadConntrack();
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
      toast.success(isFA ? 'تست تاب‌آوری آغاز شد' : 'Soak test started');
      await loadSoakResults();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSoakStarting(false);
    }
  };

  const handleStopSoak = async (id: number) => {
    try {
      await api.stopSoak(id);
      toast.info(isFA ? 'تست تاب‌آوری متوقف شد' : 'Soak test stopped');
      await loadSoakResults();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteSoak = async (id: number) => {
    if (!confirm('آیا از حذف این نتیجه تست اطمینان دارید؟')) return;
    try {
      await api.deleteSoak(id);
      await loadSoakResults();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const tabs = [
    { id: 'benchmark', label: isFA ? 'بنچمارک هوشمند' : 'Benchmark', icon: Zap, special: true },
    { id: 'pmtu', label: t.pmtuSearch, icon: Ruler },
    { id: 'tcp', label: t.tcpCheck, icon: Wifi },
    { id: 'traceroute', label: t.traceroute, icon: Route },
    { id: 'ban', label: t.banDetector, icon: ShieldAlert },
    { id: 'conntrack', label: t.conntrack, icon: Gauge },
    { id: 'soak', label: t.soakTest, icon: Clock },
  ];

  const maxHopLatency = traceHops.length > 0 ? Math.max(10, ...traceHops.map((h) => h.latency / 1e6)) : 100;

  return (
    <div className="space-y-6">
      {/* Segmented Tool Launcher */}
      <div className="bento-card rounded-3xl p-2.5 flex flex-wrap items-center gap-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 ${
                active
                  ? tab.special
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/20'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-500/20'
                  : tab.special
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 hover:bg-amber-500/20'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Benchmark */}
      {activeTab === 'benchmark' && <BenchmarkTester onSelectForTunnel={onSelectForTunnel} />}

      {/* 2. PMTU Discovery */}
      {activeTab === 'pmtu' && (
        <div className="bento-card rounded-3xl p-6 sm:p-7 max-w-2xl space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.pmtuSearch}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              جستجوی دودویی برای کشف بیشینه سایز بسته (MTU) بدون تکه‌تکه شدن در طول مسیر شبکه.
            </p>
          </div>
          <div className="flex gap-2.5">
            <input
              type="text"
              dir="ltr"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="1.1.1.1"
              className="zb-input font-mono flex-1"
            />
            <button type="button" onClick={runPMTU} disabled={loading} className="zb-btn-primary px-6">
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{loading ? 'در حال تست...' : t.runTest}</span>
            </button>
          </div>

          {pmtuResult && (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-emerald-500/30 space-y-3 animate-slide-up-fade">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">حداکثر Path-MTU کشف‌شده:</span>
                <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400" dir="ltr">
                  {pmtuResult.mtu} bytes
                </span>
              </div>
              <div className="space-y-1" dir="ltr">
                <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400"
                    style={{ width: `${Math.max(10, Math.min(100, ((pmtuResult.mtu - 1200) / 300) * 100))}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-slate-400">
                  <span>1200 B</span>
                  <span>Recommended Tunnel MTU: {Math.max(1280, pmtuResult.mtu - 80)} B</span>
                  <span>1500 B</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. TCP Reachability */}
      {activeTab === 'tcp' && (
        <div className="bento-card rounded-3xl p-6 sm:p-7 max-w-2xl space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.tcpCheck}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              سنجش زمان دست‌دهی سه مرحله‌ای TCP و باز بودن پورت سرور مقصد.
            </p>
          </div>
          <div className="flex gap-2.5">
            <input
              type="text"
              dir="ltr"
              value={tcpTarget}
              onChange={(e) => setTcpTarget(e.target.value)}
              placeholder="1.1.1.1:443"
              className="zb-input font-mono flex-1"
            />
            <button type="button" onClick={runTCP} disabled={loading} className="zb-btn-primary px-6">
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{loading ? 'بررسی...' : t.runTest}</span>
            </button>
          </div>

          {tcpResult && (
            <div
              className={`p-5 rounded-2xl border flex items-center justify-between animate-slide-up-fade ${
                tcpResult.success
                  ? 'bg-emerald-500/8 border-emerald-500/30'
                  : 'bg-rose-500/8 border-rose-500/30'
              }`}
            >
              <div className="flex items-center gap-3">
                {tcpResult.success ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                ) : (
                  <XCircle className="w-6 h-6 text-rose-500" />
                )}
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {tcpResult.success ? 'اتصال TCP با موفقیت برقرار شد' : 'عدم پاسخگویی پورت مقصد'}
                  </div>
                  {tcpResult.error && <div className="text-xs text-rose-500 mt-0.5">{tcpResult.error}</div>}
                </div>
              </div>
              {tcpResult.success && (
                <span className="text-lg font-black font-mono text-cyan-600 dark:text-cyan-400" dir="ltr">
                  {(tcpResult.latency / 1e6).toFixed(1)} ms
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. Traceroute */}
      {activeTab === 'traceroute' && (
        <div className="bento-card rounded-3xl p-6 sm:p-7 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.traceroute}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              ردیابی گام‌به‌گام روترها و گلوگاه‌های تاخیر تا مقصد.
            </p>
          </div>
          <div className="flex gap-2.5 max-w-lg">
            <input
              type="text"
              dir="ltr"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="8.8.8.8"
              className="zb-input font-mono flex-1"
            />
            <button type="button" onClick={runTraceroute} disabled={loading} className="zb-btn-primary px-6">
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Route className="w-4 h-4" />}
              <span>{loading ? 'در حال ردیابی...' : t.runTest}</span>
            </button>
          </div>

          {traceHops.length > 0 && (
            <div className="space-y-2 pt-2">
              {traceHops.map((h) => {
                const ms = h.latency / 1e6;
                const pct = Math.max(4, Math.min(100, Math.round((ms / maxHopLatency) * 100)));
                return (
                  <div
                    key={h.ttl}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200/80 dark:border-slate-800 flex items-center gap-4 text-xs font-mono"
                    dir="ltr"
                  >
                    <span className="w-8 h-7 rounded-lg bg-slate-200/80 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 shrink-0">
                      #{h.ttl}
                    </span>
                    <span className="w-44 truncate font-bold text-cyan-600 dark:text-cyan-400 shrink-0">
                      {h.host || '* * *'}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${h.reached ? 'bg-emerald-500' : 'bg-cyan-500'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-20 text-right font-bold text-slate-800 dark:text-slate-200 shrink-0">
                      {ms.toFixed(1)} ms
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. Firewall Ban Detector */}
      {activeTab === 'ban' && (
        <div className="bento-card rounded-3xl p-6 sm:p-7 max-w-2xl space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.banDetector}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              بررسی قوانین iptables / nftables و fail2ban جهت اطمینان از مسدود نبودن آی‌پی سرور همتا.
            </p>
          </div>
          <div className="flex gap-2.5">
            <input
              type="text"
              dir="ltr"
              value={peerIP}
              onChange={(e) => setPeerIP(e.target.value)}
              placeholder="10.88.1.1"
              className="zb-input font-mono flex-1"
            />
            <button type="button" onClick={runBanCheck} disabled={loading} className="zb-btn-primary px-6">
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
              <span>{t.runTest}</span>
            </button>
          </div>

          {banReport && (
            <div
              className={`p-5 rounded-2xl border space-y-2 animate-slide-up-fade ${
                banReport.banned
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <div className="flex items-center gap-2 font-extrabold text-sm">
                {banReport.banned ? <ShieldAlert className="w-5 h-5 text-rose-500" /> : <CheckCircle2 className="w-5 h-5 text-emerald-500" />}
                <span>
                  {banReport.banned ? 'هشدار: این آی‌پی در فایروال مسدود شده است!' : 'آی‌پی کاملاً آزاد است و مسدودیتی در فایروال ندارد.'}
                </span>
              </div>
              {banReport.reason && <p className="text-xs opacity-90">{banReport.reason}</p>}
              {banReport.matched_rules && banReport.matched_rules.length > 0 && (
                <div className="p-3 rounded-xl bg-black/30 font-mono text-[11px] space-y-1" dir="ltr">
                  {banReport.matched_rules.map((r, i) => (
                    <div key={i}>• {r}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 6. Conntrack Saturation Radial Gauge */}
      {activeTab === 'conntrack' && (
        <div className="bento-card rounded-3xl p-6 sm:p-7 max-w-2xl space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{t.conntrack}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                پایش ظرفیت جدول ردیابی اتصالات هسته لینوکس (nf_conntrack)
              </p>
            </div>
            <button type="button" onClick={loadConntrack} disabled={loading} className="zb-btn-secondary">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-500' : ''}`} />
              <span>بروزرسانی</span>
            </button>
          </div>

          {conntrack ? (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-6">
              <RadialGauge
                value={conntrack.usage_percent}
                size={110}
                strokeWidth={9}
                color={conntrack.usage_percent > 80 ? 'rose' : conntrack.usage_percent > 50 ? 'amber' : 'emerald'}
                label={`${conntrack.usage_percent.toFixed(1)}%`}
                sublabel="USED"
              />
              <div className="flex-1 w-full grid grid-cols-2 gap-3 text-xs font-mono" dir="ltr">
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0c1528] border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-400 block">ACTIVE SESSIONS</span>
                  <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                    {conntrack.count.toLocaleString()}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0c1528] border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-400 block">KERNEL MAX</span>
                  <span className="text-lg font-black text-slate-900 dark:text-white">
                    {conntrack.max.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">در حال خواندن اطلاعات جدول هسته...</p>
          )}
        </div>
      )}

      {/* 7. Soak Test */}
      {activeTab === 'soak' && (
        <div className="space-y-6">
          <div className="bento-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="w-5 h-5 text-emerald-500" />
                  <span>{t.soakTest}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t.soakDesc}</p>
              </div>
              <button type="button" onClick={loadSoakResults} className="zb-btn-secondary p-2.5">
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartSoak} className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">{t.protocol}</label>
                <select value={soakMethod} onChange={(e) => setSoakMethod(e.target.value as Method)} className="zb-input font-mono py-2">
                  <option value="tls-rev">tls-rev (TLS 1.3)</option>
                  <option value="udp-aead">udp-aead (UDP)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">{t.targetHost}</label>
                <input type="text" dir="ltr" value={soakTarget} onChange={(e) => setSoakTarget(e.target.value)} className="zb-input font-mono py-2" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">پورت مقصد</label>
                <input type="number" dir="ltr" value={soakPort} onChange={(e) => setSoakPort(Number(e.target.value))} className="zb-input font-mono py-2" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">{t.durationSec}</label>
                <select value={soakDuration} onChange={(e) => setSoakDuration(Number(e.target.value))} className="zb-input py-2">
                  <option value={1800}>30 دقیقه</option>
                  <option value={3600}>1 ساعت</option>
                  <option value={21600}>6 ساعت</option>
                  <option value={86400}>24 ساعت</option>
                  <option value={0}>نامحدود</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">یادداشت</label>
                <input type="text" value={soakNotes} onChange={(e) => setSoakNotes(e.target.value)} placeholder="پورت همراه اول" className="zb-input py-2" />
              </div>
              <div className="flex items-end">
                <button type="submit" disabled={soakStarting} className="zb-btn-primary w-full py-2">
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{soakStarting ? '...' : t.startSoak}</span>
                </button>
              </div>
            </form>
          </div>

          <div className="bento-card rounded-3xl p-6 space-y-4">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">تاریخچه تست‌های تاب‌آوری</h4>
            {soakResults.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">هنوز هیچ تست تاب‌آوری ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-sans font-bold">
                      <th className="pb-3 px-3">#</th>
                      <th className="pb-3 px-3">{t.protocol}</th>
                      <th className="pb-3 px-3">پورت</th>
                      <th className="pb-3 px-3">شروع</th>
                      <th className="pb-3 px-3">وضعیت</th>
                      <th className="pb-3 px-3">{t.deathReason}</th>
                      <th className="pb-3 px-3">یادداشت</th>
                      <th className="pb-3 px-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/60">
                    {soakResults.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3 text-slate-400">{s.id}</td>
                        <td className="py-3 px-3 font-bold text-cyan-600 dark:text-cyan-400">{s.method}</td>
                        <td className="py-3 px-3 text-emerald-600 dark:text-emerald-400 font-bold">{s.port}</td>
                        <td className="py-3 px-3" dir="ltr">
                          {new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </td>
                        <td className="py-3 px-3 font-sans">
                          {s.is_active || (!s.ended_at && !s.death_reason) ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              {t.active}
                            </span>
                          ) : s.death_reason?.includes('survived') ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/12 text-emerald-600 border border-emerald-500/20">
                              {t.survived}
                            </span>
                          ) : s.death_reason?.includes('stopped') ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/12 text-amber-600 border border-amber-500/20">
                              {t.stopped}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/12 text-rose-600 border border-rose-500/20">
                              {t.failed}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-sans text-slate-500 max-w-xs truncate">
                          {s.death_reason || (s.is_active ? 'در حال پایش...' : '-')}
                        </td>
                        <td className="py-3 px-3 font-sans text-slate-500">{s.notes || '-'}</td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {(s.is_active || (!s.ended_at && !s.death_reason)) && (
                              <button
                                type="button"
                                onClick={() => handleStopSoak(s.id)}
                                className="p-1.5 text-amber-500 hover:bg-amber-500/15 rounded-lg"
                                title={t.stopSoak}
                              >
                                <Square className="w-3.5 h-3.5 fill-current" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteSoak(s.id)}
                              className="p-1.5 text-rose-500 hover:bg-rose-500/15 rounded-lg"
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
