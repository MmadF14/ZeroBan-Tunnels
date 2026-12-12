import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { Tunnel, Forward, TunnelHealth, Proto, ForwardMode } from '../types';
import { HealthBadges } from '../components/HealthBadges';
import { NodeTopology } from '../components/NodeTopology';
import { MetricsHistoryChart } from '../components/MetricsHistoryChart';
import { EditTunnelModal } from '../components/EditTunnelModal';
import {
  RadialGauge,
  TrafficDistributionBar,
  getCarrierMeta,
  ModalShell
} from '../components/ui/VisualWidgets';
import { formatBytes, formatRestartInterval } from '../utils/format';
import {
  ArrowLeft,
  Copy,
  Check,
  Link2,
  Trash2,
  Shield,
  Activity,
  RefreshCw,
  Edit3,
  Plus,
  Terminal,
  AlertCircle,
  X,
  RotateCw,
  Download,
  FileText,
  Gamepad2,
  ArrowDownCircle,
  ArrowUpCircle,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Cpu,
  Lock,
  Network,
  Globe
} from 'lucide-react';

interface TunnelDetailProps {
  tunnel: Tunnel;
  onBack: () => void;
  onRefresh: () => void;
}

export const TunnelDetail: React.FC<TunnelDetailProps> = ({ tunnel, onBack, onRefresh }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [curTun, setCurTun] = useState<Tunnel>(tunnel);
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [health, setHealth] = useState<TunnelHealth | null>(null);
  const [pairLink, setPairLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pairLoading, setPairLoading] = useState(false);
  const [restarting, setRestarting] = useState(false);

  // Edit Modal State
  const [showEditModal, setShowEditModal] = useState(false);

  // Add Forward Modal State
  const [showAddFwdModal, setShowAddFwdModal] = useState(false);
  const [fwdPublicPort, setFwdPublicPort] = useState('');
  const [fwdDestPort, setFwdDestPort] = useState('');
  const [fwdProto, setFwdProto] = useState<Proto>('tcp');
  const [fwdMode, setFwdMode] = useState<ForwardMode>('preserve-ip');
  const [addingFwd, setAddingFwd] = useState(false);
  const [fwdError, setFwdError] = useState('');

  // AmneziaWG Modal State
  const [showAWGModal, setShowAWGModal] = useState(false);
  const [awgConfigText, setAwgConfigText] = useState('');
  const [awgLoading, setAwgLoading] = useState(false);
  const [copiedAWG, setCopiedAWG] = useState(false);

  const tunId = curTun.id || (curTun as any).ID || tunnel.id || (tunnel as any).ID;
  const tunName = curTun.name || (curTun as any).Name || tunnel.name || (tunnel as any).Name || `tun-${tunId}`;
  const tunMethod = curTun.method || (curTun as any).Method || tunnel.method || (tunnel as any).Method || 'udp-aead';
  const tunSubnet = curTun.subnet || (curTun as any).Subnet || tunnel.subnet || (tunnel as any).Subnet || '10.88.1.0/30';
  const tunPort = curTun.port || (curTun as any).Port || tunnel.port || (tunnel as any).Port || 55443;
  const tunMtu = curTun.mtu || (curTun as any).MTU || tunnel.mtu || (tunnel as any).MTU || 1420;
  const tunRole = curTun.role || (curTun as any).Role || tunnel.role || (tunnel as any).Role || 'iran';
  const tunEnabled = curTun.enabled ?? (curTun as any).Enabled ?? true;
  const tunBackupMethod = curTun.backup_method || (curTun as any).BackupMethod || '';
  const tunSni = curTun.sni || (curTun as any).SNI || '';

  const loadData = async () => {
    if (!tunId) return;
    try {
      const [tuns, fwds, hlths] = await Promise.all([
        api.listTunnels().catch(() => []),
        api.listForwards(tunId).catch(() => []),
        api.getHealth().catch(() => []),
      ]);
      const matched = (Array.isArray(tuns) ? tuns : []).find((x: any) => (x.id || x.ID) === tunId);
      if (matched) setCurTun(matched);
      setForwards(Array.isArray(fwds) ? fwds : []);
      const safeHlths = Array.isArray(hlths) ? hlths : [];
      const matchHlth = safeHlths.find((h) => h.tunnel_id === tunId);
      if (matchHlth) setHealth(matchHlth);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 5000);
    return () => clearInterval(timer);
  }, [tunId]);

  const handleGetPairLink = async () => {
    if (!tunId) return;
    setPairLoading(true);
    try {
      const res = await api.getPairLink(tunId);
      if (res && res.link) {
        setPairLink(res.link);
        toast.info(isFA ? 'لینک اتصال سرور مقابل تولید شد' : 'Pairing link generated');
      } else {
        toast.error('امکان دریافت لینک اتصال برای این تانل وجود ندارد.');
      }
    } catch (err: any) {
      toast.error(err.message || 'خطا در دریافت لینک اتصال');
    } finally {
      setPairLoading(false);
    }
  };

  const handleCopyLink = () => {
    if (!pairLink) return;
    navigator.clipboard.writeText(pairLink);
    setCopiedLink(true);
    toast.success(isFA ? 'لینک zb:// در کلیپ‌بورد کپی شد' : 'Copied zb:// link');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopyCmd = () => {
    if (!pairLink) return;
    navigator.clipboard.writeText(`zeroban pair "${pairLink}"`);
    setCopiedCmd(true);
    toast.success(isFA ? 'دستور لینوکس در کلیپ‌بورد کپی شد' : 'Copied CLI command');
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const loadAWGConfig = async () => {
    setShowAWGModal(true);
    setAwgLoading(true);
    try {
      const res = await api.getAmneziaWGConfig(tunId);
      if (res && res.config) setAwgConfigText(res.config);
    } catch (err: any) {
      toast.error(err.message || 'خطا در دریافت کانفیگ AmneziaWG');
    } finally {
      setAwgLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`آیا از حذف تانل "${tunName}" اطمینان دارید؟ این عملیات غیرقابل بازگشت است.`)) return;
    setDeleting(true);
    try {
      await api.deleteTunnel(tunId);
      toast.info(isFA ? `تانل "${tunName}" حذف شد` : `Tunnel "${tunName}" deleted`);
      onRefresh();
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'خطا در حذف تانل');
    } finally {
      setDeleting(false);
    }
  };

  const handleRestart = async () => {
    setRestarting(true);
    try {
      await api.restartTunnel(tunId);
      toast.success(isFA ? `سرویس تانل "${tunName}" با موفقیت ری‌استارت شد` : `Tunnel "${tunName}" restarted`);
      await loadData();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || 'خطا در ری‌استارت تانل');
    } finally {
      setRestarting(false);
    }
  };

  const handleOpenEdit = () => {
    setShowEditModal(true);
  };

  const handleAddForward = async (e: React.FormEvent) => {
    e.preventDefault();
    const pub = parseInt(fwdPublicPort, 10);
    const dest = parseInt(fwdDestPort || fwdPublicPort, 10);
    if (!pub || !dest) {
      setFwdError('شماره پورت ورودی و مقصد الزامی و باید معتبر باشد.');
      return;
    }
    setAddingFwd(true);
    setFwdError('');
    try {
      await api.createForward({
        tunnel_id: tunId,
        proto: fwdProto,
        public_port: pub,
        dest_port: dest,
        mode: fwdMode,
        enabled: true,
      });
      setFwdPublicPort('');
      setFwdDestPort('');
      setShowAddFwdModal(false);
      toast.success(isFA ? `فوروارد پورت ${pub} ➔ ${dest} ثبت شد` : `Forward ${pub} -> ${dest} added`);
      await loadData();
    } catch (err: any) {
      setFwdError(err.message || 'خطا در افزودن پورت فوروارد');
    } finally {
      setAddingFwd(false);
    }
  };

  const handleDeleteForward = async (fwdId: number) => {
    if (!confirm('آیا از حذف این فوروارد پورت اطمینان دارید؟')) return;
    try {
      await api.deleteForward(fwdId);
      toast.info(isFA ? 'قانون فوروارد حذف شد' : 'Forward rule deleted');
      await loadData();
    } catch (err: any) {
      toast.error(err.message || 'خطا در حذف پورت فوروارد');
    }
  };

  const meta = getCarrierMeta(tunMethod);
  const l0 = health?.l0 ?? tunEnabled;
  const l1 = health?.l1 ?? tunEnabled;
  const l2 = health?.l2 ?? tunEnabled;
  const l3 = health?.l3 ?? tunEnabled;
  const passedLayers = [l0, l1, l2, l3].filter(Boolean).length;
  const layerScorePct = tunEnabled ? passedLayers * 25 : 0;

  return (
    <div className="space-y-6">
      {/* Top Navigation & Action Toolbar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <button type="button" onClick={onBack} className="zb-btn-secondary">
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>{isFA ? 'بازگشت به لیست تانل‌ها' : 'Back to Tunnels'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleRestart}
            disabled={restarting}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
          >
            <RotateCw className={`w-4 h-4 ${restarting ? 'animate-spin' : ''}`} />
            <span>{restarting ? 'در حال اجرا...' : 'ری‌استارت'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenEdit}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
          >
            <Edit3 className="w-4 h-4" />
            <span>ویرایش تانل</span>
          </button>

          <button
            type="button"
            onClick={handleGetPairLink}
            disabled={pairLoading}
            className="flex-1 sm:flex-none zb-btn-cyan"
          >
            {pairLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
            <span>دریافت لینک Pair</span>
          </button>

          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>حذف</span>
          </button>
        </div>
      </div>

      {/* Pairing Link Drawer Banner */}
      {pairLink && (
        <div className="bento-card rounded-3xl p-5 sm:p-6 border border-cyan-500/40 space-y-4 animate-slide-up-fade">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-cyan-600 dark:text-cyan-400">
              <Link2 className="w-5 h-5" />
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">اطلاعات اتصال سرور مقابل (Pairing)</h4>
            </div>
            <button
              type="button"
              onClick={() => setPairLink('')}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">لینک پیوند وب‌پنل (zb://):</label>
              <div className="flex items-center gap-2">
                <input type="text" readOnly dir="ltr" value={pairLink} className="zb-input font-mono text-cyan-600 dark:text-cyan-300 select-all" />
                <button type="button" onClick={handleCopyLink} className="zb-btn-cyan shrink-0">
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? 'کپی شد' : 'کپی'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-emerald-500" />
                <span>دستور ترمینال لینوکس (Linux CLI):</span>
              </label>
              <div className="flex items-center gap-2">
                <input type="text" readOnly dir="ltr" value={`zeroban pair "${pairLink}"`} className="zb-input font-mono select-all" />
                <button type="button" onClick={handleCopyCmd} className="zb-btn-secondary shrink-0">
                  {copiedCmd ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedCmd ? 'کپی شد' : 'کپی دستور'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hero Tunnel Overview Bento Card */}
      <div className="bento-card rounded-3xl overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500" />
        <div className="p-6 sm:p-7 space-y-6">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 pb-6 border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center gap-5">
              <RadialGauge
                value={layerScorePct}
                size={84}
                strokeWidth={7}
                color={layerScorePct === 100 ? 'emerald' : layerScorePct >= 50 ? 'amber' : 'rose'}
                label={`${passedLayers}/4`}
                sublabel="LAYERS"
              />
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                    {tunName}
                  </h2>
                  <span
                    className={`text-xs px-3 py-0.5 rounded-full font-bold border ${
                      tunRole === 'iran'
                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-cyan-500/12 text-cyan-600 dark:text-cyan-300 border-cyan-500/30'
                    }`}
                  >
                    {tunRole === 'iran' ? 'سرور ایران' : 'سرور خارج'}
                  </span>
                  <span className={`text-xs px-2.5 py-0.5 rounded-lg border font-mono font-bold ${meta.classes}`}>
                    {meta.label}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400" dir="ltr">
                  Interface: <span className="text-emerald-600 dark:text-emerald-400 font-bold">zb-{tunName}</span> • CIDR: {tunSubnet} • Port: {tunPort}
                </p>
              </div>
            </div>

            <HealthBadges l0={l0} l1={l1} l2={l2} l3={l3} />
          </div>

          {/* 4-Layer Architecture Health Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              { id: 'L0', title: 'واحد پردازشی (Process)', sub: `zeroban-engine@${tunName}`, ok: l0, icon: Cpu },
              { id: 'L1', title: 'حامل رمزنگاری (Carrier)', sub: `${tunMethod} :${tunPort}`, ok: l1, icon: Lock },
              { id: 'L2', title: 'شبکه تانل (TUN Ping)', sub: tunSubnet, ok: l2, icon: Network },
              { id: 'L3', title: 'سرویس‌های مقصد (Forwards)', sub: `${forwards.length} Active Rule(s)`, ok: l3, icon: Globe },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border transition-all ${
                    item.ok
                      ? 'bg-emerald-500/[0.05] border-emerald-500/25'
                      : 'bg-rose-500/[0.06] border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-mono font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Icon className={`w-4 h-4 ${item.ok ? 'text-emerald-500' : 'text-rose-500'}`} />
                      <span>{item.id}</span>
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.ok
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {item.ok ? 'PASS' : 'DOWN'}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.title}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate" dir="ltr">
                    {item.sub}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Spec Grid + Bandwidth Bento */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Traffic & Stability Box */}
            <div className="lg:col-span-7 p-5 rounded-2xl bg-slate-50/90 dark:bg-[#080e1c] border border-slate-200/80 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-emerald-500" />
                  <span>ترافیک تبادل‌شده و پایداری تانل</span>
                </h4>
                <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                  Kernel Netlink Counters
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0c1528] border border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                    <ArrowDownCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">دریافت (RX)</span>
                    <span className="font-mono font-extrabold text-sm text-slate-900 dark:text-white" dir="ltr">
                      {formatBytes(curTun.rx_bytes)}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0c1528] border border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/12 text-cyan-500 flex items-center justify-center shrink-0">
                    <ArrowUpCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">ارسال (TX)</span>
                    <span className="font-mono font-extrabold text-sm text-slate-900 dark:text-white" dir="ltr">
                      {formatBytes(curTun.tx_bytes)}
                    </span>
                  </div>
                </div>
              </div>

              <TrafficDistributionBar rxBytes={curTun.rx_bytes} txBytes={curTun.tx_bytes} />
            </div>

            {/* Technical Specs Box */}
            <div className="lg:col-span-5 p-5 rounded-2xl bg-slate-50/90 dark:bg-[#080e1c] border border-slate-200/80 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[11px] text-slate-400 block">سایز بسته (MTU)</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{tunMtu} bytes</span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block">دامنه استتار SNI</span>
                <span className="font-mono font-bold text-cyan-600 dark:text-cyan-300 truncate block" dir="ltr">
                  {tunSni || 'Embedded'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block">ری‌استارت خودکار</span>
                <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatRestartInterval((curTun as any).auto_restart)}</span>
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block">سیستم Failover</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                  {tunBackupMethod ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{tunBackupMethod || 'غیرفعال'}</span>
                </span>
              </div>
              <div className="col-span-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <span className="text-[11px] text-slate-400 block">استتار ضد Active-Probing (Decoy)</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 truncate block mt-0.5">
                  {(curTun as any).decoy_addr ? `Proxy: ${(curTun as any).decoy_addr}` : 'NovaEdge Cloud Portal (200 OK)'}
                </span>
              </div>
            </div>
          </div>

          {/* AmneziaWG Config Export Banner */}
          {(tunMethod === 'amneziawg' || tunMethod === 'wireguard') && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-500/12 via-teal-500/8 to-cyan-500/12 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-500" />
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    کانفیگ رسمی AmneziaWG (ضد DPI لایه ۳)
                  </h4>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  شامل پکت‌های Junk و هدرهای تصادفی (H1–H4) آماده ایمپورت در کلاینت رسمی AmneziaWG.
                </p>
              </div>
              <button type="button" onClick={loadAWGConfig} className="zb-btn-primary shrink-0">
                <FileText className="w-4 h-4" />
                <span>دریافت کانفیگ (.conf)</span>
              </button>
            </div>
          )}

          {/* RUDP-FEC Gaming Card */}
          {(tunMethod === 'rudp-fec' || tunMethod === 'kcp-fec' || (curTun as any).fec_enabled) && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-cyan-500/8 to-indigo-500/10 border border-emerald-500/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gamepad2 className="w-5 h-5 text-emerald-500" />
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    موتور گیمینگ و ضد پکت‌لاس Reed-Solomon RUDP-FEC
                  </h4>
                </div>
                <span className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                  Zero-RTT Recovery
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-400 block text-[10px]">Data / Parity</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {(curTun as any).fec_data || 10} : {(curTun as any).fec_parity || 3}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-400 block text-[10px]">تحمل پکت‌لاس</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    تا {Math.round((((curTun as any).fec_parity || 3) / (((curTun as any).fec_data || 10) + ((curTun as any).fec_parity || 3))) * 100)}%
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-400 block text-[10px]">تایمر تخلیه</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {(curTun as any).fec_timeout_ms || 10} ms
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800">
                  <span className="text-slate-400 block text-[10px]">حالت آنتروپی</span>
                  <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">
                    {(curTun as any).entropy_mode || 'gaming'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Single-Tunnel Live Topology Visualizer */}
      <NodeTopology
        tunnel={curTun}
        healthList={health ? [health] : []}
        forwards={forwards}
      />

      {/* Port Forwards Attached to This Tunnel */}
      <div className="bento-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>پورت‌های فوروارد شده روی این تانل ({forwards.length})</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              قوانین فعال انتقال پورت بین سرور ایران و خارج روی اینترفیس zb-{tunName}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setFwdError('');
              setShowAddFwdModal(true);
            }}
            className="zb-btn-primary"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن پورت فوروارد</span>
          </button>
        </div>

        {forwards.length === 0 ? (
          <div className="text-center py-10 text-slate-500 dark:text-slate-400 text-xs space-y-2 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
            <p className="font-semibold">هنوز هیچ فوروارد پورتی روی این تانل ثبت نشده است.</p>
            <p className="text-[11px]">برای هدایت ترافیک پورت‌ها (مثلاً 443 یا 2053) دکمه بالا را بزنید.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl:text-right ltr:text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                  <th className="pb-3 px-3">مسیر انتقال پورت</th>
                  <th className="pb-3 px-3">پروتکل</th>
                  <th className="pb-3 px-3">حالت مسیردهی</th>
                  <th className="pb-3 px-3">وضعیت</th>
                  <th className="pb-3 px-3 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/60 font-mono">
                {forwards.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-3 font-bold">
                      <div className="inline-flex items-center gap-2" dir="ltr">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          Iran :{f.public_port}
                        </span>
                        <span className="text-slate-400">➔</span>
                        <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                          Kharej :{f.dest_port}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 uppercase text-slate-600 dark:text-slate-300 font-bold">{f.proto}</td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-sans font-semibold border ${
                          f.mode === 'preserve-ip'
                            ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border-indigo-500/25'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/25'
                        }`}
                      >
                        {f.mode}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="text-emerald-600 dark:text-emerald-400 font-sans font-bold text-[11px] inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>فعال</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteForward(f.id)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Historical Metrics & Uptime Chart */}
      <MetricsHistoryChart tunnelId={tunId} isFa={isFA} />

      {/* Edit Tunnel Modal */}
      <EditTunnelModal
        open={showEditModal}
        tunnel={curTun}
        forwards={forwards}
        isFa={isFA}
        onClose={() => setShowEditModal(false)}
        onSaved={async (updated) => {
          setCurTun(updated);
          toast.success(isFA ? 'مشخصات تانل بروزرسانی شد' : 'Tunnel updated');
          await loadData();
          onRefresh();
        }}
      />

      {/* Add Forward Modal */}
      <ModalShell
        open={showAddFwdModal}
        onClose={() => setShowAddFwdModal(false)}
        title="افزودن فوروارد پورت"
        subtitle={`هدایت پورت روی تانل ${tunName}`}
        icon={<Plus className="w-5 h-5" />}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAddForward} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت ورودی (ایران)</label>
              <input type="number" required placeholder="443" value={fwdPublicPort} onChange={(e) => setFwdPublicPort(e.target.value)} className="zb-input font-mono" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت مقصد (خارج)</label>
              <input type="number" required placeholder="443" value={fwdDestPort} onChange={(e) => setFwdDestPort(e.target.value)} className="zb-input font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل</label>
              <select value={fwdProto} onChange={(e) => setFwdProto(e.target.value as Proto)} className="zb-input font-mono">
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">حالت فوروارد</label>
              <select value={fwdMode} onChange={(e) => setFwdMode(e.target.value as ForwardMode)} className="zb-input">
                <option value="preserve-ip">Preserve-IP</option>
                <option value="snat">SNAT</option>
              </select>
            </div>
          </div>

          {fwdError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{fwdError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setShowAddFwdModal(false)} className="zb-btn-secondary">
              انصراف
            </button>
            <button type="submit" disabled={addingFwd} className="zb-btn-primary">
              {addingFwd && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>ثبت فوروارد</span>
            </button>
          </div>
        </form>
      </ModalShell>

      {/* AmneziaWG Config Modal */}
      <ModalShell
        open={showAWGModal}
        onClose={() => setShowAWGModal(false)}
        title="کانفیگ کلاینت AmneziaWG"
        subtitle={`فایل zb-${tunName}.conf آماده اتصال مستقیم`}
        icon={<Shield className="w-5 h-5" />}
      >
        {awgLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
            <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
            <span className="text-xs">در حال دریافت کانفیگ رمزگذاری‌شده...</span>
          </div>
        ) : (
          <div className="space-y-4">
            <pre
              dir="ltr"
              className="w-full h-56 p-4 rounded-2xl bg-[#050811] text-emerald-400 font-mono text-xs overflow-auto border border-slate-800 text-left"
            >
              {awgConfigText}
            </pre>

            <div className="flex items-center justify-end gap-3">
              <a
                href={`${api.getBaseUrl()}/api/tunnels/${tunId}/amneziawg-config?download=1`}
                download={`zb-${tunName}.conf`}
                className="zb-btn-secondary"
              >
                <Download className="w-4 h-4" />
                <span>دانلود (.conf)</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(awgConfigText);
                  setCopiedAWG(true);
                  toast.success('کانفیگ AmneziaWG کپی شد');
                  setTimeout(() => setCopiedAWG(false), 2000);
                }}
                className="zb-btn-primary"
              >
                {copiedAWG ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedAWG ? 'کپی شد!' : 'کپی در کلیپ‌بورد'}</span>
              </button>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
};
