import React, { useEffect, useState, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { Tunnel, TunnelHealth, SystemEvent, Forward } from '../types';
import { LiveLogsViewer } from '../components/LiveLogsViewer';
import { NodeTopology } from '../components/NodeTopology';
import { HealthBadges } from '../components/HealthBadges';
import {
  SparklineChart,
  RadialGauge,
  TrafficDistributionBar,
  getCarrierMeta
} from '../components/ui/VisualWidgets';
import { formatBytes } from '../utils/format';
import {
  Network,
  ArrowLeftRight,
  Activity,
  ShieldCheck,
  Plus,
  Link2,
  ChevronRight,
  Zap,
  AlertTriangle,
  Info,
  AlertCircle,
  HardDriveDownload,
  Sparkles,
  ExternalLink,
  RotateCw,
  Copy,
  Globe
} from 'lucide-react';

interface DashboardProps {
  onSelectTunnel: (tunnel: Tunnel) => void;
  onNavigate: (tab: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onSelectTunnel, onNavigate }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [healthList, setHealthList] = useState<TunnelHealth[]>([]);
  const [events, setEvents] = useState<SystemEvent[]>([]);
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [loading, setLoading] = useState(true);
  const [restartingId, setRestartingId] = useState<number | null>(null);

  const handleQuickRestart = async (e: React.MouseEvent, tun: Tunnel) => {
    e.stopPropagation();
    setRestartingId(tun.id);
    try {
      await api.restartTunnel(tun.id);
      toast.success(isFA ? `تانل ${tun.name} ری‌استارت شد` : `Tunnel ${tun.name} restarted`);
    } catch (err: any) {
      toast.error(err.message || 'Restart failed');
    } finally {
      setRestartingId(null);
    }
  };

  const handleQuickCopyLink = async (e: React.MouseEvent, tun: Tunnel) => {
    e.stopPropagation();
    try {
      const res = await api.getPairLink(tun.id);
      if (res?.link) {
        await navigator.clipboard.writeText(res.link);
        toast.success(isFA ? `لینک zb:// تانل ${tun.name} کپی شد` : `Copied zb:// link for ${tun.name}`);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to copy link');
    }
  };

  useEffect(() => {
    let mounted = true;
    const fetchData = async () => {
      try {
        const [tunData, hlthData, evData, fwdData] = await Promise.all([
          api.listTunnels().catch(() => []),
          api.getHealth().catch(() => []),
          api.listEvents(12).catch(() => []),
          api.listForwards().catch(() => []),
        ]);
        if (!mounted) return;
        setTunnels(Array.isArray(tunData) ? tunData : []);
        setHealthList(Array.isArray(hlthData) ? hlthData : []);
        setEvents(Array.isArray(evData) ? evData : []);
        setForwards(Array.isArray(fwdData) ? fwdData : []);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchData();
    const timer = setInterval(fetchData, 6000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const safeTunnels = Array.isArray(tunnels) ? tunnels : [];
  const safeHealthList = Array.isArray(healthList) ? healthList : [];
  const safeEvents = Array.isArray(events) ? events : [];
  const safeForwards = Array.isArray(forwards) ? forwards : [];

  const activeCount = safeTunnels.filter((tun) => tun.enabled).length;
  const healthyCount = safeHealthList.filter((h) => h.healthy).length;
  const totalRx = safeTunnels.reduce((acc, tun) => acc + (tun.rx_bytes || 0), 0);
  const totalTx = safeTunnels.reduce((acc, tun) => acc + (tun.tx_bytes || 0), 0);
  const totalTrafficBytes = totalRx + totalTx;

  const healthPct = useMemo(() => {
    if (activeCount === 0) return 100;
    if (safeHealthList.length === 0) return 100;
    return Math.round((healthyCount / Math.max(1, activeCount)) * 100);
  }, [activeCount, healthyCount, safeHealthList.length]);

  const getEventStyle = (level: string) => {
    switch (level) {
      case 'error':
        return { icon: AlertCircle, cls: 'text-rose-500 bg-rose-500/12 border-rose-500/25' };
      case 'warn':
        return { icon: AlertTriangle, cls: 'text-amber-500 bg-amber-500/12 border-amber-500/25' };
      default:
        return { icon: Info, cls: 'text-emerald-500 bg-emerald-500/12 border-emerald-500/25' };
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Command Center Banner */}
      <div className="relative overflow-hidden bento-card rounded-3xl p-6 sm:p-7 border border-emerald-500/20">
        <div className="absolute -top-24 -left-20 w-80 h-80 bg-emerald-500/15 rounded-full blur-[90px] pointer-events-none" />
        <div className="absolute -bottom-24 -right-20 w-80 h-80 bg-cyan-500/15 rounded-full blur-[90px] pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <RadialGauge
              value={healthPct}
              size={84}
              strokeWidth={7}
              color={healthPct >= 80 ? 'emerald' : healthPct >= 50 ? 'amber' : 'rose'}
              label={`${healthPct}%`}
              sublabel="HEALTH"
            />
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                <Sparkles className="w-3 h-3" />
                <span>{isFA ? 'مرکز فرماندهی هسته ضد فیلترینگ' : 'ZeroBan Anti-DPI Control Center'}</span>
              </div>
              <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {isFA ? 'پایداری و رمزنگاری شبکه در وضعیت بهینه' : 'Network Control Plane & Encrypted Mesh'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl leading-relaxed">
                {isFA
                  ? `هم‌اکنون ${activeCount} تانل فعال و ${safeForwards.length} قانون هدایت پورت روی هسته لینوکس در حال تبادل ترافیک هستند.`
                  : `${activeCount} active tunnel(s) and ${safeForwards.length} port forwarding rule(s) operating in kernel space.`}
              </p>
            </div>
          </div>

          {/* Hero Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => onNavigate('new-tunnel')}
              className="zb-btn-primary flex-1 sm:flex-none"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>{t.newTunnel}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pair')}
              className="zb-btn-cyan flex-1 sm:flex-none"
            >
              <Link2 className="w-4 h-4" />
              <span>{t.pair}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('diagnostics')}
              className="zb-btn-secondary flex-1 sm:flex-none"
            >
              <Zap className="w-4 h-4 text-amber-500" />
              <span>{isFA ? 'بنچمارک هوشمند' : 'Benchmark'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Bento KPI Metric Cards with Sparklines */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Active Tunnels */}
        <div
          onClick={() => onNavigate('tunnels')}
          className="bento-card bento-card-hover rounded-3xl p-5 cursor-pointer flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t.activeTunnels}</span>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1">
                {activeCount}
                <span className="text-sm font-medium text-slate-400 dark:text-slate-500"> / {safeTunnels.length}</span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
              <Network className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-end justify-between pt-1">
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              {isFA ? 'مدیریت حامل‌ها ←' : 'Manage tunnels →'}
            </span>
            <SparklineChart data={[2, 3, 3, 4, Math.max(2, activeCount + 1), Math.max(3, activeCount + 2)]} color="emerald" />
          </div>
        </div>

        {/* KPI 2: Health Matrix */}
        <div
          onClick={() => onNavigate('tunnels')}
          className="bento-card bento-card-hover rounded-3xl p-5 cursor-pointer flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t.healthyTunnels}</span>
              <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                {healthyCount}
                <span className="text-xs font-sans font-semibold text-slate-400 dark:text-slate-500 mr-1.5">
                  {isFA ? 'سالم (L0–L3)' : 'Healthy'}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-500 dark:text-cyan-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-end justify-between pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Hysteresis Active
            </span>
            <SparklineChart data={[88, 92, 95, 94, 98, healthPct]} color="cyan" />
          </div>
        </div>

        {/* KPI 3: Port Forwards */}
        <div
          onClick={() => onNavigate('tunnels')}
          className="bento-card bento-card-hover rounded-3xl p-5 cursor-pointer flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t.forwards}</span>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1">
                {safeForwards.length}
                <span className="text-xs font-sans font-semibold text-slate-400 dark:text-slate-500 mr-1.5">
                  {isFA ? 'قانون فعال' : 'Rules'}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-500 dark:text-indigo-400">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-end justify-between pt-1">
            <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
              Preserve-IP / nftables
            </span>
            <SparklineChart data={[4, 6, 6, 8, 9, Math.max(4, safeForwards.length + 3)]} color="indigo" />
          </div>
        </div>

        {/* KPI 4: Total Bandwidth */}
        <div className="bento-card rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t.totalTraffic}</span>
              <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1" dir="ltr">
                {formatBytes(totalTrafficBytes)}
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-500 dark:text-amber-400">
              <HardDriveDownload className="w-5 h-5" />
            </div>
          </div>
          <TrafficDistributionBar rxBytes={totalRx} txBytes={totalTx} compact />
        </div>
      </div>

      {/* Interactive 5-Stage Topology Visualizer */}
      <NodeTopology
        tunnels={safeTunnels}
        healthList={safeHealthList}
        forwards={safeForwards}
        onSelectTunnel={onSelectTunnel}
        onCreateTunnel={() => onNavigate('new-tunnel')}
      />

      {/* Split Bento Row: Active Tunnels Matrix (7 cols) + Recent Events Timeline (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Active Tunnels Quick Matrix */}
        <div className="lg:col-span-7 bento-card rounded-3xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-500">
                <Network className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {isFA ? 'کنترل سریع تانل‌های فعال' : 'Active Tunnels Control'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isFA ? 'وضعیت لحظه‌ای حامل‌ها، سلامت L0–L3 و حجم ترافیک' : 'Live carrier telemetry, L0–L3 health and traffic'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('tunnels')}
              className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
            >
              <span>{isFA ? 'همه تانل‌ها' : 'View all'}</span>
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {isFA ? 'در حال خواندن وضعیت تانل‌ها...' : 'Loading tunnel telemetry...'}
            </div>
          ) : safeTunnels.length === 0 ? (
            <div className="py-10 text-center space-y-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isFA ? 'هیچ تانلی ثبت نشده است.' : 'No tunnels configured yet.'}
              </p>
              <button type="button" onClick={() => onNavigate('new-tunnel')} className="zb-btn-primary">
                <Plus className="w-4 h-4" />
                <span>{t.newTunnel}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {safeTunnels.slice(0, 5).map((tun) => {
                const hlth = safeHealthList.find((h) => h.tunnel_id === tun.id);
                const meta = getCarrierMeta(tun.method);
                const fwdCount = safeForwards.filter((f) => f.tunnel_id === tun.id).length;
                const endpoint = tun.active_addr || tun.iran_addr || '0.0.0.0';
                return (
                  <div
                    key={tun.id}
                    onClick={() => onSelectTunnel(tun)}
                    className="group p-4 rounded-2xl bg-slate-50/90 hover:bg-white dark:bg-[#090f1d]/90 dark:hover:bg-[#0f1930] border border-slate-200/80 hover:border-emerald-500/35 dark:border-slate-800/90 transition-all cursor-pointer space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            hlth?.healthy
                              ? 'bg-emerald-500 animate-pulse'
                              : tun.enabled
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 group-hover:text-emerald-500 transition-colors">
                          {tun.name}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          tun.role === 'iran'
                            ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/25'
                            : 'bg-cyan-500/10 text-cyan-500 border-cyan-500/25'
                        }`}>
                          {tun.role === 'iran' ? (isFA ? 'ایران' : 'Iran') : (isFA ? 'خارج' : 'Kharej')}
                        </span>
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border font-semibold ${meta.classes}`}>
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <HealthBadges
                          l0={hlth?.l0 ?? tun.enabled}
                          l1={hlth?.l1 ?? tun.enabled}
                          l2={hlth?.l2 ?? tun.enabled}
                          l3={hlth?.l3 ?? tun.enabled}
                          compact
                        />
                        <button
                          type="button"
                          onClick={(e) => handleQuickCopyLink(e, tun)}
                          title={isFA ? 'کپی لینک zb://' : 'Copy zb:// link'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleQuickRestart(e, tun)}
                          disabled={restartingId === tun.id}
                          title={isFA ? 'ری‌استارت سریع' : 'Quick restart'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-50"
                        >
                          <RotateCw className={`w-3.5 h-3.5 ${restartingId === tun.id ? 'animate-spin text-emerald-400' : ''}`} />
                        </button>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-400 transition-colors" />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1" dir="ltr">
                        <Globe className="w-3 h-3 text-cyan-500/80" />
                        {endpoint}:{tun.port}
                      </span>
                      <span dir="ltr">{tun.subnet}</span>
                      <span>MTU {tun.mtu}</span>
                      <span>{fwdCount} {isFA ? 'فوروارد' : 'forwards'}</span>
                    </div>

                    <TrafficDistributionBar rxBytes={tun.rx_bytes} txBytes={tun.tx_bytes} compact />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* System Events & Security Timeline */}
        <div className="lg:col-span-5 bento-card rounded-3xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-500">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {isFA ? 'رویدادهای امنیتی و Failover' : 'System & Failover Events'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isFA ? 'آخرین تصمیمات ایجنت پایش سلامت' : 'Recent reconciler and health events'}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-mono px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 font-semibold">
              {safeEvents.length} {isFA ? 'رویداد' : 'Events'}
            </span>
          </div>

          {safeEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-emerald-500/40" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isFA ? 'هیچ خطا یا رخداد غیرعادی ثبت نشده است.' : 'No warnings or failover events recorded.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {safeEvents.slice(0, 10).map((rawEv: any, idx: number) => {
                const evId = rawEv.id ?? rawEv.ID ?? idx;
                const evLevel = (rawEv.level ?? rawEv.Level ?? 'info') as string;
                const evKind = (rawEv.kind ?? rawEv.Kind ?? evLevel) as string;
                const evAt = (rawEv.at ?? rawEv.At ?? '') as string;
                const evMessage = (rawEv.message ?? rawEv.Message ?? '') as string;
                const st = getEventStyle(evLevel);
                const EvIcon = st.icon;
                return (
                  <div
                    key={evId}
                    className="p-3 rounded-2xl bg-slate-50/90 dark:bg-[#090f1d]/90 border border-slate-200/80 dark:border-slate-800/80 flex items-start gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                  >
                    <div className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${st.cls}`}>
                      <EvIcon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {evKind}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                          {evAt ? new Date(evAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </span>
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 mt-1.5 leading-relaxed break-words">
                        {evMessage || (isFA ? 'رویداد سیستم ثبت شد' : 'System event recorded')}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Structured Broadcast Terminal */}
      <LiveLogsViewer />
    </div>
  );
};
