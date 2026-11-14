import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Activity, ShieldAlert, Network, ArrowRight, Gauge, CheckCircle2, XCircle } from 'lucide-react';
import { PMTUResult, TCPResult, TracerouteHop, BanReport, ConntrackStats } from '../types';

export const DiagnosticsPage: React.FC = () => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'pmtu' | 'tcp' | 'traceroute' | 'ban' | 'conntrack'>('pmtu');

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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyan-400" />
          <span>{t.diagnostics}</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          مجموعه ابزارهای تشخیصی برای یافتن MTU بهینه، تست مسیر، پایش کانترکت و کشف بن فایروال.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-dark-border pb-3">
        {[
          { id: 'pmtu', label: t.pmtuSearch },
          { id: 'tcp', label: t.tcpCheck },
          { id: 'traceroute', label: t.traceroute },
          { id: 'ban', label: t.banDetector },
          { id: 'conntrack', label: t.conntrack },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === tab.id
                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                : 'text-slate-400 hover:text-white bg-dark-surface border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* PMTU Tool */}
      {activeTab === 'pmtu' && (
        <div className="glass-panel p-6 rounded-2xl max-w-xl space-y-4">
          <h3 className="text-base font-bold text-slate-100">{t.pmtuSearch}</h3>
          <p className="text-xs text-slate-400">
            جستجوی باینری برای کشف حداکثر سایز پکت (MTU) بدون تکه‌تکه شدن (Don't Fragment) در طول مسیر اینترنت.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="1.1.1.1"
              className="flex-1 bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 outline-none"
            />
            <button
              onClick={runPMTU}
              disabled={loading}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold"
            >
              {loading ? 'در حال تست...' : t.runTest}
            </button>
          </div>

          {pmtuResult && (
            <div className="p-4 rounded-xl bg-dark-surface border border-dark-border text-center space-y-1">
              <span className="text-xs text-slate-400">حداکثر MTU بدون تکه‌تکه‌شدگی:</span>
              <div className="text-2xl font-bold font-mono text-emerald-400">{pmtuResult.mtu} بایت</div>
            </div>
          )}
        </div>
      )}

      {/* TCP Check Tool */}
      {activeTab === 'tcp' && (
        <div className="glass-panel p-6 rounded-2xl max-w-xl space-y-4">
          <h3 className="text-base font-bold text-slate-100">{t.tcpCheck}</h3>
          <p className="text-xs text-slate-400">
            بررسی دسترسی‌پذیری و زمان تاخیر اتصال به آدرس و پورت مورد نظر.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={tcpTarget}
              onChange={(e) => setTcpTarget(e.target.value)}
              placeholder="1.1.1.1:443"
              className="flex-1 bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 outline-none"
            />
            <button
              onClick={runTCP}
              disabled={loading}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold"
            >
              {loading ? 'در حال بررسی...' : t.runTest}
            </button>
          </div>

          {tcpResult && (
            <div className="p-4 rounded-xl bg-dark-surface border border-dark-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                {tcpResult.success ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-400" />
                )}
                <span className="text-xs font-medium text-slate-200">
                  {tcpResult.success ? 'اتصال موفق' : 'اتصال ناموفق: ' + tcpResult.error}
                </span>
              </div>
              <span className="text-xs font-mono text-cyan-400">
                {(tcpResult.latency / 1e6).toFixed(1)} ms
              </span>
            </div>
          )}
        </div>
      )}

      {/* Traceroute Tool */}
      {activeTab === 'traceroute' && (
        <div className="glass-panel p-6 rounded-2xl space-y-4">
          <h3 className="text-base font-bold text-slate-100">{t.traceroute}</h3>
          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="8.8.8.8"
              className="flex-1 bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 outline-none"
            />
            <button
              onClick={runTraceroute}
              disabled={loading}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold"
            >
              {loading ? 'در حال ردیابی...' : t.runTest}
            </button>
          </div>

          {traceHops.length > 0 && (
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-right text-xs font-mono">
                <thead>
                  <tr className="border-b border-dark-border text-slate-400">
                    <th className="pb-2 px-3">TTL</th>
                    <th className="pb-2 px-3">هاپ / سرور</th>
                    <th className="pb-2 px-3">تاخیر</th>
                    <th className="pb-2 px-3">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-border/40">
                  {traceHops.map((h) => (
                    <tr key={h.ttl} className="text-slate-200">
                      <td className="py-2 px-3">{h.ttl}</td>
                      <td className="py-2 px-3 text-cyan-400">{h.host}</td>
                      <td className="py-2 px-3">{(h.latency / 1e6).toFixed(1)} ms</td>
                      <td className="py-2 px-3">
                        {h.reached ? (
                          <span className="text-emerald-400">رسید به مقصد</span>
                        ) : (
                          <span className="text-slate-400">در مسیر</span>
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
        <div className="glass-panel p-6 rounded-2xl max-w-xl space-y-4">
          <h3 className="text-base font-bold text-slate-100">{t.banDetector}</h3>
          <p className="text-xs text-slate-400">
            بررسی اینکه آیا قوانین فایروال سرور (توسط fail2ban یا محدودیت اتصالات) IP تانل را بلاک کرده‌اند یا خیر.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={peerIP}
              onChange={(e) => setPeerIP(e.target.value)}
              placeholder="10.88.1.1"
              className="flex-1 bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs font-mono text-slate-100 outline-none"
            />
            <button
              onClick={runBanCheck}
              disabled={loading}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl text-xs font-semibold"
            >
              {loading ? 'در حال بررسی فایروال...' : t.runTest}
            </button>
          </div>

          {banReport && (
            <div className={`p-4 rounded-xl border ${
              banReport.banned 
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' 
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            }`}>
              <div className="flex items-center gap-2 font-bold text-sm mb-1">
                {banReport.banned ? <ShieldAlert className="w-5 h-5 text-rose-400" /> : <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
                <span>{banReport.banned ? 'آدرس در فایروال مسدود شده است!' : 'هیچ قانونی این IP را مسدود نکرده است.'}</span>
              </div>
              {banReport.reason && <p className="text-xs text-slate-300 mt-1">{banReport.reason}</p>}
              {banReport.matched_rules && banReport.matched_rules.length > 0 && (
                <div className="mt-2 space-y-1 font-mono text-[11px] bg-dark-bg/60 p-2.5 rounded-lg">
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
        <div className="glass-panel p-6 rounded-2xl max-w-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-100">{t.conntrack}</h3>
            <button
              onClick={loadConntrack}
              disabled={loading}
              className="px-3 py-1.5 bg-dark-card border border-dark-border text-slate-200 rounded-xl text-xs font-semibold"
            >
              {loading ? 'در حال دریافت...' : 'بروزرسانی آمار'}
            </button>
          </div>

          {conntrack ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>تعداد اتصالات فعال: {conntrack.count.toLocaleString()}</span>
                <span>حداکثر مجاز (Max): {conntrack.max.toLocaleString()}</span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-3 rounded-full bg-dark-surface overflow-hidden border border-dark-border">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full transition-all"
                  style={{ width: `${Math.min(conntrack.usage_percent, 100)}%` }}
                ></div>
              </div>

              <div className="text-center font-mono text-sm font-bold text-emerald-400">
                {conntrack.usage_percent.toFixed(2)}% اشغال جدول Conntrack
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">دکمه «بروزرسانی آمار» را برای مشاهده وضعیت جدول بزنید.</p>
          )}
        </div>
      )}
    </div>
  );
};
