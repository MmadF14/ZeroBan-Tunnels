import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, Forward, TunnelHealth, Role, Method, Proto, ForwardMode } from '../types';
import { HealthBadges } from '../components/HealthBadges';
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
  ExternalLink,
  Power,
  RotateCw,
  Download,
  FileText,
  Zap,
  Gamepad2,
  ArrowDownCircle,
  ArrowUpCircle,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Layers
} from 'lucide-react';

interface TunnelDetailProps {
  tunnel: Tunnel;
  onBack: () => void;
  onRefresh: () => void;
}

export const TunnelDetail: React.FC<TunnelDetailProps> = ({ tunnel, onBack, onRefresh }) => {
  const { t } = useLanguage();
  const [curTun, setCurTun] = useState<Tunnel>(tunnel);
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [health, setHealth] = useState<TunnelHealth | null>(null);
  const [pairLink, setPairLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pairLoading, setPairLoading] = useState(false);

  // Edit Modal State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editName, setEditName] = useState(curTun.name || (curTun as any).Name || '');
  const [editRole, setEditRole] = useState<Role>(curTun.role || (curTun as any).Role || 'iran');
  const [editMethod, setEditMethod] = useState<Method>(curTun.method || (curTun as any).Method || 'udp-aead');
  const [editRemoteIP, setEditRemoteIP] = useState((curTun as any).active_addr || (curTun as any).ActiveAddr || curTun.iran_addr || (curTun as any).IranAddr || '');
  const [editProfile, setEditProfile] = useState((curTun as any).profile || (curTun as any).Profile || 'reverse');
  const [editSubnet, setEditSubnet] = useState(curTun.subnet || (curTun as any).Subnet || '10.88.1.0/30');
  const [editPort, setEditPort] = useState(String(curTun.port || (curTun as any).Port || 55443));
  const [editMtu, setEditMtu] = useState(String(curTun.mtu || (curTun as any).MTU || 1420));
  const [editSni, setEditSni] = useState(curTun.sni || (curTun as any).SNI || '');
  const [editDecoyAddr, setEditDecoyAddr] = useState((curTun as any).decoy_addr || (curTun as any).DecoyAddr || '');
  const [editFecEnabled, setEditFecEnabled] = useState((curTun as any).fec_enabled ?? true);
  const [editFecData, setEditFecData] = useState(String((curTun as any).fec_data || 10));
  const [editFecParity, setEditFecParity] = useState(String((curTun as any).fec_parity || 3));
  const [editFecTimeoutMs, setEditFecTimeoutMs] = useState(String((curTun as any).fec_timeout_ms || 10));
  const [editEntropyMode, setEditEntropyMode] = useState((curTun as any).entropy_mode || 'gaming');
  const [editBackupMethod, setEditBackupMethod] = useState<string>(curTun.backup_method || (curTun as any).BackupMethod || '');
  const [editForwardPorts, setEditForwardPorts] = useState('');
  const [editAutoRestartPreset, setEditAutoRestartPreset] = useState<string>('0');
  const [editCustomRestartHours, setEditCustomRestartHours] = useState<string>('10');
  const [editPortWarning, setEditPortWarning] = useState('');
  const [editEnabled, setEditEnabled] = useState(curTun.enabled ?? (curTun as any).Enabled ?? true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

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
      const matched = (Array.isArray(tuns) ? tuns : []).find(
        (t: any) => (t.id || t.ID) === tunId
      );
      if (matched) {
        setCurTun(matched);
      }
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
  }, [tunId]);

  const handleGetPairLink = async () => {
    if (!tunId) {
      alert('شناسه تانل یافت نشد.');
      return;
    }
    setPairLoading(true);
    try {
      const res = await api.getPairLink(tunId);
      if (res && res.link) {
        setPairLink(res.link);
      } else {
        alert('امکان دریافت لینک اتصال برای این تانل وجود ندارد.');
      }
    } catch (err: any) {
      alert(err.message || 'خطا در دریافت لینک اتصال');
    } finally {
      setPairLoading(false);
    }
  };

  const handleCopyLink = () => {
    if (!pairLink) return;
    navigator.clipboard.writeText(pairLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const loadAWGConfig = async () => {
    setShowAWGModal(true);
    setAwgLoading(true);
    try {
      const res = await api.getAmneziaWGConfig(tunId);
      if (res && res.config) {
        setAwgConfigText(res.config);
      }
    } catch (err: any) {
      alert(err.message || 'خطا در دریافت کانفیگ AmneziaWG');
    } finally {
      setAwgLoading(false);
    }
  };

  const handleCopyCmd = () => {
    if (!pairLink) return;
    const cmd = `zeroban pair "${pairLink}"`;
    navigator.clipboard.writeText(cmd);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const handleDelete = async () => {
    if (!confirm(`آیا از حذف تانل "${tunName}" اطمینان دارید؟ این عملیات غیرقابل بازگشت است.`)) return;
    setDeleting(true);
    try {
      await api.deleteTunnel(tunId);
      onRefresh();
      onBack();
    } catch (err: any) {
      alert(err.message || 'خطا در حذف تانل');
    } finally {
      setDeleting(false);
    }
  };

  const [restarting, setRestarting] = useState(false);
  const handleRestart = async () => {
    setRestarting(true);
    try {
      await api.restartTunnel(tunId);
      alert(`سرویس تانل "${tunName}" با موفقیت مجدداً راه‌اندازی (Restart) شد.`);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'خطا در ری‌استارت تانل');
    } finally {
      setRestarting(false);
    }
  };

  // Check Port Conflict on blur
  const handleCheckEditPort = async (pStr: string) => {
    const p = parseInt(pStr, 10);
    if (!p || p < 1 || p > 65535) {
      setEditPortWarning('');
      return;
    }
    try {
      const res = await api.checkPort(p, tunId);
      if (res && res.in_use) {
        setEditPortWarning(res.message || `هشدار: پورت ${p} ممکن است در سیستم یا تانل دیگری اشغال باشد.`);
      } else {
        setEditPortWarning('');
      }
    } catch {
      setEditPortWarning('');
    }
  };

  // Open Edit Modal with current data
  const handleOpenEdit = () => {
    setEditName(tunName);
    setEditRole(tunRole);
    setEditMethod(tunMethod);
    const remIP = (curTun as any).active_addr || (curTun as any).ActiveAddr || curTun.iran_addr || (curTun as any).IranAddr || '';
    setEditRemoteIP(remIP);
    setEditProfile((curTun as any).profile || (curTun as any).Profile || 'reverse');
    setEditSubnet(curTun.subnet || (curTun as any).Subnet || '10.88.1.0/30');
    setEditPort(String(tunPort));
    setEditMtu(String(tunMtu));
    setEditSni(tunSni);
    setEditDecoyAddr((curTun as any).decoy_addr || (curTun as any).DecoyAddr || '');
    setEditFecEnabled((curTun as any).fec_enabled ?? true);
    setEditFecData(String((curTun as any).fec_data || 10));
    setEditFecParity(String((curTun as any).fec_parity || 3));
    setEditFecTimeoutMs(String((curTun as any).fec_timeout_ms || 10));
    setEditEntropyMode((curTun as any).entropy_mode || 'gaming');
    setEditBackupMethod(tunBackupMethod);
    setEditEnabled(tunEnabled);
    setEditPortWarning('');
    setEditError('');

    // Populate forwarded ports string
    if (forwards && forwards.length > 0) {
      const fwdStr = forwards
        .map((f) => (f.public_port === f.dest_port ? String(f.public_port) : `${f.public_port}:${f.dest_port}`))
        .join(', ');
      setEditForwardPorts(fwdStr);
    } else {
      setEditForwardPorts('');
    }

    // Populate auto restart
    const ar = (curTun as any).auto_restart || 0;
    if ([0, 30, 60, 120, 360, 600, 720, 1440].includes(ar)) {
      setEditAutoRestartPreset(String(ar));
      setEditCustomRestartHours('10');
    } else if (ar > 0) {
      setEditAutoRestartPreset('custom');
      setEditCustomRestartHours(String(Math.round(ar / 60) || 10));
    } else {
      setEditAutoRestartPreset('0');
      setEditCustomRestartHours('10');
    }

    setShowEditModal(true);
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    setEditError('');

    let restartMins = 0;
    if (editAutoRestartPreset === 'custom') {
      const h = parseFloat(editCustomRestartHours) || 0;
      restartMins = Math.round(h * 60);
    } else {
      restartMins = parseInt(editAutoRestartPreset, 10) || 0;
    }

    try {
      const updated = await api.updateTunnel(tunId, {
        name: editName.trim(),
        role: editRole,
        method: editMethod,
        remote_ip: editRemoteIP.trim() || undefined,
        profile: editProfile.trim() || undefined,
        subnet: editSubnet.trim() || undefined,
        port: parseInt(editPort, 10) || tunPort,
        mtu: parseInt(editMtu, 10) || tunMtu,
        sni: editSni.trim(),
        decoy_addr: editDecoyAddr.trim(),
        backup_method: (editBackupMethod as Method) || undefined,
        enabled: editEnabled,
        auto_restart: restartMins,
        forward_ports: editForwardPorts.trim() || undefined,
        fec_enabled: editMethod === 'rudp-fec' ? editFecEnabled : undefined,
        fec_data: editMethod === 'rudp-fec' ? (parseInt(editFecData, 10) || 10) : undefined,
        fec_parity: editMethod === 'rudp-fec' ? (parseInt(editFecParity, 10) || 3) : undefined,
        fec_timeout_ms: editMethod === 'rudp-fec' ? (parseInt(editFecTimeoutMs, 10) || 10) : undefined,
        entropy_mode: editMethod === 'rudp-fec' ? editEntropyMode : undefined,
      });
      setCurTun(updated);
      setShowEditModal(false);
      await loadData();
      onRefresh();
    } catch (err: any) {
      setEditError(err.message || 'خطا در بروزرسانی تانل');
    } finally {
      setSavingEdit(false);
    }
  };

  // Add Port Forward Submit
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
      await loadData();
    } catch (err: any) {
      alert(err.message || 'خطا در حذف پورت فوروارد');
    }
  };

  const getMethodBadge = (m: string) => {
    switch (m) {
      case 'tls-rev':
        return { label: 'TLS-Rev (Reality)', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' };
      case 'ws-cdn':
        return { label: 'WS-CDN (Cloudflare)', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' };
      case 'ss-aead':
        return { label: 'SS-2022 AEAD', color: 'text-purple-400 bg-purple-500/10 border-purple-500/20' };
      case 'rathole':
        return { label: 'Rathole Multiplex', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
      case 'udp-aead':
        return { label: 'UDP-AEAD (Anti-DPI)', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
      case 'wireguard':
        return { label: 'WireGuard Kernel', color: 'text-sky-400 bg-sky-500/10 border-sky-500/20' };
      case 'amneziawg':
        return { label: 'AmneziaWG (AWG)', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
      case '6to4':
        return { label: '6to4 (SIT+IPIP6)', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20' };
      case '6to4-gre':
        return { label: '6to4-GRE (SIT+IP6GRE)', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20' };
      case 'sit':
        return { label: 'SIT (Proto 41)', color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' };
      case 'ipip':
        return { label: 'IPIP (Proto 4)', color: 'text-blue-400 bg-blue-500/10 border-blue-500/20' };
      case 'gre':
        return { label: 'GRE (Proto 47)', color: 'text-violet-400 bg-violet-500/10 border-violet-500/20' };
      case 'ip6gre':
        return { label: 'IP6GRE (over IPv6)', color: 'text-violet-400 bg-violet-500/10 border-violet-500/20' };
      case 'ipip6':
        return { label: 'IPIP6 (IPv4 over IPv6)', color: 'text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/20' };
      case 'ip6ip6':
        return { label: 'IP6IP6 (IPv6 only)', color: 'text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/20' };
      case 'xfrm-ipsec':
        return { label: 'XFRM IPsec ESP', color: 'text-rose-400 bg-rose-500/10 border-rose-500/20' };
      case 'fou-gre':
        return { label: 'FOU-GRE (UDP 47)', color: 'text-teal-400 bg-teal-500/10 border-teal-500/20' };
      case 'gue-ipip':
        return { label: 'GUE-IPIP (UDP Encap)', color: 'text-teal-400 bg-teal-500/10 border-teal-500/20' };
      case 'ecmp-lanes':
        return { label: 'ECMP-Lanes (Multipath)', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' };
      case 'vxlan':
        return { label: 'VXLAN (L2 UDP 4789)', color: 'text-orange-400 bg-orange-500/10 border-orange-500/20' };
      case 'gretap':
        return { label: 'GRETAP (L2 Ethernet)', color: 'text-pink-400 bg-pink-500/10 border-pink-500/20' };
      case 'ip6gretap':
        return { label: 'IP6GRETAP (L2 over IPv6)', color: 'text-pink-400 bg-pink-500/10 border-pink-500/20' };
      case 'eoip':
        return { label: 'EoIP (MikroTik L2)', color: 'text-lime-400 bg-lime-500/10 border-lime-500/20' };
      default:
        return { label: m || 'Direct', color: 'text-slate-300 bg-slate-500/10 border-slate-500/20' };
    }
  };

  const badge = getMethodBadge(tunMethod);

  return (
    <div className="space-y-6">
      {/* Top action bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-dark-border/60">
        <button
          onClick={onBack}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700/80 border border-slate-700/80 text-slate-300 hover:text-white text-xs font-medium transition-colors"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>بازگشت به لیست تانل‌ها</span>
        </button>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          {/* Restart Button */}
          <button
            onClick={handleRestart}
            disabled={restarting}
            className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-slate-800 hover:bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:border-amber-500/50 text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-sm shadow-amber-900/10 disabled:opacity-50"
            title="راه‌اندازی مجدد (Restart) سرویس موتور تانل"
          >
            <RotateCw className={`w-4 h-4 ${restarting ? 'animate-spin' : ''}`} />
            <span>{restarting ? 'در حال اجرا...' : 'ری‌استارت'}</span>
          </button>

          {/* Edit Button */}
          <button
            onClick={handleOpenEdit}
            className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 hover:border-emerald-500/50 text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-sm shadow-emerald-900/10"
          >
            <Edit3 className="w-4 h-4" />
            <span>ویرایش تانل</span>
          </button>

          {/* Pair link button */}
          <button
            onClick={handleGetPairLink}
            disabled={pairLoading}
            className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-400 text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {pairLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Link2 className="w-4 h-4" />
            )}
            <span>دریافت لینک اتصال (Pair)</span>
          </button>

          {/* Delete button */}
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>حذف</span>
          </button>
        </div>
      </div>

      {/* Pairing Link Banner if generated */}
      {pairLink && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#0f172a] border border-cyan-500/40 space-y-4 shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-cyan-600 dark:text-cyan-400">
              <Link2 className="w-5 h-5" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">اطلاعات اتصال سرور مقابل (Pairing)</h4>
            </div>
            <button
              onClick={() => setPairLink('')}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Setup Link row */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">لینک پیوند برای وب پنل سرور دیگر:</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={pairLink}
                className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 font-mono text-xs text-cyan-700 dark:text-cyan-300 select-all outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="shrink-0 px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'کپی شد!' : 'کپی لینک'}</span>
              </button>
            </div>
          </div>

          {/* CLI Command row */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
              <span>دستور اجرای مستقیم در ترمینال لینوکس (Linux CLI):</span>
            </label>
            <div className="flex items-center gap-2">
              <div
                dir="ltr"
                className="flex-1 bg-slate-100 dark:bg-black/60 border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 font-mono text-xs text-slate-800 dark:text-slate-200 select-all overflow-x-auto whitespace-nowrap"
              >
                zeroban pair "{pairLink}"
              </div>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="shrink-0 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
              >
                {copiedCmd ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCmd ? 'کپی شد!' : 'کپی دستور'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Info Card */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-6 shadow-sm dark:shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800/80">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 font-mono flex items-center gap-2">
                <span>{tunName}</span>
              </h2>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                  tunRole === 'iran'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30'
                }`}
              >
                {tunRole === 'iran' ? 'سرور ایران' : 'سرور خارج'}
              </span>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                  tunEnabled
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                    : 'bg-slate-200 dark:bg-slate-700/40 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }`}
              >
                {tunEnabled ? 'فعال' : 'غیرفعال'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              اینترفیس لینوکس: <span className="text-emerald-600 dark:text-emerald-400">zb-{tunName}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <HealthBadges
              l0={health?.l0 ?? tunEnabled}
              l1={health?.l1 ?? tunEnabled}
              l2={health?.l2 ?? tunEnabled}
              l3={health?.l3 ?? tunEnabled}
            />
          </div>
        </div>

        {/* Configuration grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">نوع حامل (Carrier)</span>
            <span className={`inline-block font-mono text-[11px] px-2 py-0.5 rounded-md border font-semibold ${badge.color}`}>
              {badge.label}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">ساب‌نت تانل</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{tunSubnet}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">پورت ارتباطی</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{tunPort}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">سایز بسته (MTU)</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{tunMtu}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">پروتکل جایگزین (Failover)</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
              {tunBackupMethod || 'هیچ‌کدام'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">دامنه SNI استتار</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold truncate block">
              {tunSni || 'پیش‌فرض'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-800/80">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">استتار ضد فیلترینگ (Decoy)</span>
            <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold truncate block text-emerald-600 dark:text-emerald-400">
              {(curTun as any).decoy_addr || (curTun as any).DecoyAddr ? `پروکسی: ${(curTun as any).decoy_addr || (curTun as any).DecoyAddr}` : 'پورتال داخلی (NovaEdge)'}
            </span>
          </div>
        </div>

        {/* Live Traffic & Auto-Restart & Failover Overview */}
        <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-[#131e36]/70 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>آمار ترافیک مصرفی و وضعیت پایداری تانل</span>
            </h4>
            <span className="text-[10px] text-slate-400 font-mono">
              ثبت‌شده از اینترفیس zb-{tunName}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {/* Download */}
            <div className="p-3 rounded-lg bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/60 flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                <ArrowDownCircle className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">حجم دریافت (دانلود / RX)</span>
                <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatBytes(curTun.rx_bytes)}
                </span>
              </div>
            </div>

            {/* Upload */}
            <div className="p-3 rounded-lg bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/60 flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/10 text-cyan-500 flex items-center justify-center shrink-0">
                <ArrowUpCircle className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">حجم ارسال (آپلود / TX)</span>
                <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatBytes(curTun.tx_bytes)}
                </span>
              </div>
            </div>

            {/* Auto Restart */}
            <div className="p-3 rounded-lg bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/60 flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">ری‌استارت دوره‌ای خودکار</span>
                <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                  {formatRestartInterval((curTun as any).auto_restart)}
                </span>
              </div>
            </div>

            {/* Failover Status */}
            <div className="p-3 rounded-lg bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/60 flex items-center gap-3">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                tunBackupMethod ? 'bg-emerald-500/10 text-emerald-500' : 'bg-slate-500/10 text-slate-400'
              }`}>
                {tunBackupMethod ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
              </div>
              <div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">سیستم Failover خودکار</span>
                <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                  {tunBackupMethod ? `فعال (${tunBackupMethod})` : 'غیرفعال'}
                </span>
              </div>
            </div>
          </div>

          {tunBackupMethod && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-2.5 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                مکانیزم Failover: در صورتی که اتصال L1/L2 بیش از <strong>۴۵ ثانیه</strong> قطع شود یا ترافیکی عبور نکند، ایجنت به‌صورت خودکار هر دو سرور را به پروتکل <strong>{tunBackupMethod}</strong> سوئیچ می‌کند و سرویس موتور تانل را مجدداً راه‌اندازی می‌نماید. سیستم هر ۱ ساعت اتصال حامل اصلی را تست کرده و در صورت پایداری بازمی‌گردد.
              </span>
            </div>
          )}
        </div>

        {/* AmneziaWG / WireGuard Obfuscation & Client Config */}
        {(tunMethod === 'amneziawg' || tunMethod === 'wireguard') && (
          <div className="mt-4 p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-sky-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-500" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  کانفیگ رسمی AmneziaWG (کلاینت ضد فیلترینگ DPI)
                </h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-semibold border border-emerald-500/30">
                  لایه ۳ وایرگارد
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                این تانل از پکت‌های زباله (Junk) و هدرهای تصادفی (H1-H4) جهت دور زدن DPI استفاده می‌کند. فایل .conf آماده اتصال مستقیم در اپلیکیشن رسمی AmneziaWG است.
              </p>
            </div>
            <button
              onClick={loadAWGConfig}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-900/30 shrink-0"
            >
              <FileText className="w-4 h-4" />
              <span>دریافت کانفیگ AmneziaWG (.conf)</span>
            </button>
          </div>
        )}

        {/* FEC & Gaming Optimizer Card */}
        {(tunMethod === 'rudp-fec' || (curTun as any).fec_enabled) && (
          <div className="mt-4 p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-blue-500/10 border border-emerald-500/30 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-5 h-5 text-emerald-500" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  بهینه‌ساز پیشرفته گیمینگ و پکت‌لاس (Reed-Solomon RUDP-FEC)
                </h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold border border-emerald-500/30">
                  Zero-RTT Recovery Active
                </span>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                Reed-Solomon GF(2^8) Cauchy
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              این تانل بسته‌های مفقود را به صورت بلادرنگ و با تاخیر میکروثانیه‌ای بازسازی می‌کند. بسته‌های بازی آنلاین بدون بافرینگ و بدون ارسال مجدد (Zero Round-Trip) تحویل می‌شوند.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
              <div className="p-3 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block mb-0.5">نسبت دیتا / افزونگی</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                  {(curTun as any).fec_data || 10} دیتا + {(curTun as any).fec_parity || 3} توازن
                </span>
              </div>
              <div className="p-3 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block mb-0.5">حداکثر پکت‌لاس قابل نجات</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  تا {Math.round((((curTun as any).fec_parity || 3) / (((curTun as any).fec_data || 10) + ((curTun as any).fec_parity || 3))) * 100)}٪ پکت‌لاس لحظه‌ای
                </span>
              </div>
              <div className="p-3 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block mb-0.5">تایمر تخلیه فوری</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                  {(curTun as any).fec_timeout_ms || 10} میلی‌ثانیه (پینگ صفر)
                </span>
              </div>
              <div className="p-3 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block mb-0.5">موتور آنتروپی ترافیک</span>
                <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">
                  {(curTun as any).entropy_mode || 'gaming'} (ضد DPI هوش مصنوعی)
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Forwards on this Tunnel */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-xl">
        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800/80">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              <span>فوروارد پورت‌های این تانل</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">پورت‌هایی که ترافیک آن‌ها از طریق این تانل منتقل می‌شود.</p>
          </div>

          <button
            onClick={() => {
              setFwdError('');
              setShowAddFwdModal(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-900/30"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن پورت فوروارد</span>
          </button>
        </div>

        {forwards.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs space-y-2">
            <p>هنوز هیچ فوروارد پورتی روی این تانل تعریف نشده است.</p>
            <p className="text-[11px] text-slate-500">برای انتقال ترافیک کاربران (مثلاً پورت 443 یا 8080) دکمه «افزودن پورت فوروارد» را بزنید.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-3 px-3">پورت ورودی (ایران)</th>
                  <th className="pb-3 px-3">پورت مقصد (خارج)</th>
                  <th className="pb-3 px-3">پروتکل</th>
                  <th className="pb-3 px-3">حالت فوروارد</th>
                  <th className="pb-3 px-3">وضعیت</th>
                  <th className="pb-3 px-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {forwards.map((f) => (
                  <tr key={f.id} className="text-slate-200 hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-3 font-semibold text-emerald-400">{f.public_port}</td>
                    <td className="py-3 px-3">{f.dest_port}</td>
                    <td className="py-3 px-3 uppercase text-slate-400">{f.proto}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-sans ${
                          f.mode === 'preserve-ip'
                            ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                            : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        }`}
                      >
                        {f.mode}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="text-emerald-400 font-sans font-medium text-[11px] flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                        <span>فعال</span>
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <button
                        onClick={() => handleDeleteForward(f.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        title="حذف فوروارد"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Tunnel Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-emerald-500">
                <Edit3 className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">ویرایش تانل {tunName}</h3>
              </div>
              <button
                onClick={() => setShowEditModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">نام تانل</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">نقش سرور</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as Role)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="iran">سرور ایران (مبدا کاربران)</option>
                    <option value="kharej">سرور خارج (مقصد اینترنت آزاد)</option>
                  </select>
                </div>
              </div>

              {/* Remote IP & Direction */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    آدرس سرور مقابل (Remote IP)
                  </label>
                  <input
                    type="text"
                    placeholder="198.51.100.10"
                    value={editRemoteIP}
                    onChange={(e) => setEditRemoteIP(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    حالت اتصال (Tunnel mode)
                  </label>
                  <select
                    value={editProfile}
                    onChange={(e) => setEditProfile(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="reverse">معکوس (REVERSE — ایران شنود، خارج متصل)</option>
                    <option value="direct">مستقیم (DIRECT — خارج شنود، ایران متصل)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل حامل (Method)</label>
                  <select
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as Method)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <optgroup label="حامل‌های ضد فیلتر و رمزگذاری‌شده (Anti-DPI & Encrypted)">
                      <option value="rathole-noise">rathole-noise (ضد DPI با آنتروپی نویز - پیشنهادی)</option>
                      <option value="rathole-tcp">rathole-tcp (مالتی‌پلکسر پرسرعت چند گیگابیتی)</option>
                      <option value="rathole-tls">rathole-tls (TLS 1.3 Reality با جعل SNI)</option>
                      <option value="tls-rev">tls-rev (TLS Reverse Reality با دکوی)</option>
                      <option value="backhaul">backhaul (بک‌هال مالتی‌پورت)</option>
                      <option value="nginx-ws-decoy">nginx-ws-decoy (Nginx Reverse WS + استتار سایت واقعی)</option>
                      <option value="ws-cdn">ws-cdn (WebSocket Cloudflare)</option>
                      <option value="ss-aead">ss-aead (Shadowsocks 2022)</option>
                      <option value="udp-aead">udp-aead (رمزنگاری ChaCha20 ضد فیلتر)</option>
                      <option value="rudp-fec">rudp-fec (تصحیح خطای رید-سولومون ضد پکت‌لاس)</option>
                      <option value="packet">packet (پکت‌تانل با پدینگ تصادفی)</option>
                      <option value="backpack">backpack (BackPack ضد اثر انگشت)</option>
                    </optgroup>
                    <optgroup label="تانل‌های لایه ۳ لینوکس (L3 Direct & Kernel)">
                      <option value="amneziawg">amneziawg (AmneziaWG ضد فیلترینگ با هدرهای رندوم)</option>
                      <option value="wireguard">wireguard (کرنل ChaCha20-Poly1305)</option>
                      <option value="6to4">6to4 (SIT + IPIP6)</option>
                      <option value="6to4-gre">6to4-gre (SIT + IP6GRE)</option>
                      <option value="sit">sit (IPv6-in-IPv4, proto 41)</option>
                      <option value="ipip">ipip (IPv4-in-IPv4, proto 4)</option>
                      <option value="gre">gre (GRE proto 47)</option>
                      <option value="ip6gre">ip6gre (GRE over IPv6)</option>
                      <option value="ipip6">ipip6 (IPv4 over IPv6)</option>
                      <option value="ip6ip6">ip6ip6 (IPv6 over IPv6)</option>
                      <option value="xfrm-ipsec">xfrm-ipsec (GRE + IPsec ESP)</option>
                      <option value="fou-gre">fou-gre (GRE inside UDP)</option>
                      <option value="gue-ipip">gue-ipip (IPIP inside GUE/UDP)</option>
                      <option value="ecmp-lanes">ecmp-lanes (2-8 parallel GRE)</option>
                    </optgroup>
                    <optgroup label="تانل‌های لایه ۲ اترنت (L2 Direct & TAP)">
                      <option value="eoip">eoip (MikroTik-compatible)</option>
                      <option value="gretap">gretap (Ethernet over GRE)</option>
                      <option value="ip6gretap">ip6gretap (Ethernet over IPv6 GRE)</option>
                      <option value="vxlan">vxlan (Ethernet over UDP 4789)</option>
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>پورت ارتباطی حامل</span>
                    <span className="text-[10px] text-slate-500">پورت اصلی تانل</span>
                  </label>
                  <input
                    type="number"
                    required
                    value={editPort}
                    onChange={(e) => {
                      setEditPort(e.target.value);
                      if (editPortWarning) setEditPortWarning('');
                    }}
                    onBlur={() => handleCheckEditPort(editPort)}
                    className={`w-full bg-slate-50 dark:bg-[#131e36] border ${
                      editPortWarning ? 'border-amber-500' : 'border-slate-300 dark:border-slate-700/80'
                    } rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500`}
                  />
                  {editPortWarning && (
                    <div className="mt-1 text-[11px] text-amber-500 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{editPortWarning}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Subnet & MTU */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    ساب‌نت تانل (Subnet)
                  </label>
                  <input
                    type="text"
                    value={editSubnet}
                    onChange={(e) => setEditSubnet(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                    placeholder="10.88.1.0/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">سایز بسته (MTU)</label>
                  <input
                    type="number"
                    value={editMtu}
                    onChange={(e) => setEditMtu(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Forward Ports */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-700/70 space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    <span>پورت‌های فوروارد شده (Forward Ports)</span>
                  </span>
                  <span className="text-[10px] text-slate-500">مثال: 443, 8080, 2053 یا 80:8080</span>
                </label>
                <input
                  type="text"
                  placeholder="443, 80, 2053, 8443 یا 80:8080"
                  value={editForwardPorts}
                  onChange={(e) => setEditForwardPorts(e.target.value)}
                  className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <p className="text-[11px] text-slate-500">
                  پورت‌های ترافیک عبوری (کاربران) که روی این تانل فوروارد می‌شوند. ویرایش این فیلد، فورواردهای تانل را به صورت خودکار همگام می‌کند.
                </p>
              </div>

              {/* SNI: ONLY shown if protocol requires SNI */}
              {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy'].includes(editMethod) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    دامنه استتار SNI (مخصوص این پروتکل)
                  </label>
                  <input
                    type="text"
                    placeholder="speedtest.net یا download.windowsupdate.com"
                    value={editSni}
                    onChange={(e) => setEditSni(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy', 'rathole-noise', 'rathole-tcp', 'backhaul'].includes(editMethod) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>آدرس وب استتار (Decoy Camouflage Proxy)</span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400">خالی = پورتال ابری تعبیه‌شده</span>
                  </label>
                  <input
                    type="text"
                    placeholder="خالی برای پورتال ابری تعبیه‌شده یا 127.0.0.1:80"
                    value={editDecoyAddr}
                    onChange={(e) => setEditDecoyAddr(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    در صورت فعال بودن، هرگونه پویش یا پروبینگ فیلترینگ به این آدرس هدایت شده یا پورتال شرکتی نمایش داده می‌شود.
                  </p>
                </div>
              )}

              {/* FEC & Gaming Optimizer Configuration */}
              {editMethod === 'rudp-fec' && (
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-sky-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Gamepad2 className="w-4 h-4 text-emerald-500" />
                      <span>بهینه‌ساز گیمینگ و پکت‌لاس (Reed-Solomon FEC & Entropy)</span>
                    </label>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold border border-emerald-500/30">
                      Zero-RTT Recovery
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    تصحیح خطای پیشگیرانه جهت بازسازی بلادرنگ بسته‌های مفقود بدون افزایش پینگ و شکل‌دهی آنتروپی ضد DPI
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => { setEditFecData('10'); setEditFecParity('3'); setEditFecTimeoutMs('10'); setEditEntropyMode('gaming'); }}
                      className={`p-2 rounded-lg border text-right transition-all text-xs ${
                        editFecData === '10' && editFecParity === '3' && editEntropyMode === 'gaming'
                          ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 font-bold'
                          : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div>متعادل (۱۰:۳)</div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">بازیابی تا ۲۳٪</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditFecData('10'); setEditFecParity('2'); setEditFecTimeoutMs('10'); setEditEntropyMode('gaming'); }}
                      className={`p-2 rounded-lg border text-right transition-all text-xs ${
                        editFecData === '10' && editFecParity === '2' && editEntropyMode === 'gaming'
                          ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 font-bold'
                          : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div>کم‌مصرف (۱۰:۲)</div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">بازیابی تا ۱۶٪</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditFecData('10'); setEditFecParity('5'); setEditFecTimeoutMs('15'); setEditEntropyMode('gaming'); }}
                      className={`p-2 rounded-lg border text-right transition-all text-xs ${
                        editFecData === '10' && editFecParity === '5'
                          ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 font-bold'
                          : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div>شدید (۱۰:۵)</div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">بازیابی تا ۳۳٪</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditFecData('10'); setEditFecParity('3'); setEditFecTimeoutMs('10'); setEditEntropyMode('max-stealth'); }}
                      className={`p-2 rounded-lg border text-right transition-all text-xs ${
                        editEntropyMode === 'max-stealth'
                          ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 font-bold'
                          : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div>Max-Stealth</div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">آنتروپی عمیق</div>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">بسته‌های دیتا</label>
                      <input
                        type="number"
                        min="2"
                        max="128"
                        value={editFecData}
                        onChange={(e) => setEditFecData(e.target.value)}
                        className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">بسته‌های افزونگی</label>
                      <input
                        type="number"
                        min="1"
                        max="64"
                        value={editFecParity}
                        onChange={(e) => setEditFecParity(e.target.value)}
                        className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">تایمر تخلیه (ms)</label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={editFecTimeoutMs}
                        onChange={(e) => setEditFecTimeoutMs(e.target.value)}
                        className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">موتور آنتروپی</label>
                      <select
                        value={editEntropyMode}
                        onChange={(e) => setEditEntropyMode(e.target.value)}
                        className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                      >
                        <option value="gaming">گیمینگ (Gaming)</option>
                        <option value="balanced">متعادل (Balanced)</option>
                        <option value="max-stealth">Max-Stealth</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Failover Protocol */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-700/70 space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>پروتکل جایگزین در صورت قطعی (Failover Method)</span>
                  </span>
                  <span className="text-[10px] text-slate-500">پیش‌فرض: غیرفعال</span>
                </label>
                <select
                  value={editBackupMethod}
                  onChange={(e) => setEditBackupMethod(e.target.value)}
                  className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="">هیچ‌کدام (غیرفعال)</option>
                  <optgroup label="حامل‌های ضد فیلتر و رمزگذاری‌شده (Anti-DPI & Encrypted)">
                    <option value="rathole-noise">rathole-noise (Rathole Noise)</option>
                    <option value="rathole-tcp">rathole-tcp (Rathole TCP-Mux)</option>
                    <option value="backhaul">backhaul (Backhaul)</option>
                    <option value="nginx-ws-decoy">nginx-ws-decoy (Nginx WS Decoy)</option>
                    <option value="udp-aead">udp-aead (UDP AEAD)</option>
                    <option value="tls-rev">tls-rev (TLS 1.3 Reality)</option>
                    <option value="ws-cdn">ws-cdn (WebSocket CDN)</option>
                    <option value="ss-aead">ss-aead (Shadowsocks 2022)</option>
                  </optgroup>
                  <optgroup label="تانل‌های لایه ۳ و ۲ (L3/L2 Direct & Kernel)">
                    <option value="amneziawg">amneziawg (AmneziaWG)</option>
                    <option value="wireguard">wireguard (WireGuard kernel)</option>
                    <option value="6to4">6to4 (6to4)</option>
                    <option value="gre">gre (GRE proto 47)</option>
                    <option value="ipip">ipip (IPIP proto 4)</option>
                    <option value="vxlan">vxlan (VXLAN)</option>
                    <option value="eoip">eoip (EoIP)</option>
                  </optgroup>
                </select>
                <p className="text-[11px] text-slate-500">
                  اگر حامل اصلی بیش از ۴۵ ثانیه پاسخگو نباشد، هر دو سرور به صورت خودکار به این حامل جایگزین سوئیچ می‌کنند.
                </p>
              </div>

              {/* Scheduled Auto-Restart */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-700/70 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span>ری‌استارت دوره‌ای خودکار تانل</span>
                  </label>
                  <span className="text-[10px] text-slate-500">جلوگیری از افت سرعت با گذشت زمان</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={editAutoRestartPreset}
                    onChange={(e) => setEditAutoRestartPreset(e.target.value)}
                    className="bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  >
                    <option value="0">غیرفعال (بدون ری‌استارت خودکار)</option>
                    <option value="30">هر ۳۰ دقیقه</option>
                    <option value="60">هر ۱ ساعت</option>
                    <option value="120">هر ۲ ساعت</option>
                    <option value="360">هر ۶ ساعت</option>
                    <option value="600">هر ۱۰ ساعت (پیشنهادی)</option>
                    <option value="720">هر ۱۲ ساعت</option>
                    <option value="1440">هر ۲۴ ساعت (روزانه)</option>
                    <option value="custom">زمان دلخواه (بر حسب ساعت)</option>
                  </select>
                  {editAutoRestartPreset === 'custom' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="720"
                        value={editCustomRestartHours}
                        onChange={(e) => setEditCustomRestartHours(e.target.value)}
                        placeholder="ساعت"
                        className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                      />
                      <span className="text-xs text-slate-500 whitespace-nowrap">ساعت</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <input
                  type="checkbox"
                  id="editEnabledToggle"
                  checked={editEnabled}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-500 bg-slate-100 dark:bg-[#131e36] border-slate-300 dark:border-slate-700"
                />
                <label htmlFor="editEnabledToggle" className="text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  فعال بودن تانل و راه‌اندازی سرویس
                </label>
              </div>

              {editError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-6 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl shadow-lg shadow-emerald-900/30 flex items-center gap-2 disabled:opacity-50 transition-colors"
                >
                  {savingEdit && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>ذخیره تغییرات</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Forward Modal */}
      {showAddFwdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-700/80 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <Plus className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">افزودن فوروارد پورت</h3>
              </div>
              <button
                onClick={() => setShowAddFwdModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddForward} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت ورودی (ایران)</label>
                  <input
                    type="number"
                    required
                    placeholder="مثال: 443"
                    value={fwdPublicPort}
                    onChange={(e) => setFwdPublicPort(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت مقصد (خارج)</label>
                  <input
                    type="number"
                    required
                    placeholder="پیش‌فرض = همان پورت"
                    value={fwdDestPort}
                    onChange={(e) => setFwdDestPort(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل</label>
                  <select
                    value={fwdProto}
                    onChange={(e) => setFwdProto(e.target.value as Proto)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">حالت فوروارد</label>
                  <select
                    value={fwdMode}
                    onChange={(e) => setFwdMode(e.target.value as ForwardMode)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="preserve-ip">Preserve-IP (حفظ آی‌پی اصلی کاربر)</option>
                    <option value="snat">SNAT (فوروارد ساده NAT)</option>
                  </select>
                </div>
              </div>

              {fwdError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{fwdError}</span>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddFwdModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/60"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={addingFwd}
                  className="px-6 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl shadow-lg shadow-emerald-900/30 flex items-center gap-2 disabled:opacity-50"
                >
                  {addingFwd && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>ثبت فوروارد</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AmneziaWG Config Modal */}
      {showAWGModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#0b1329] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-emerald-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  کانفیگ کلاینت AmneziaWG
                </h3>
              </div>
              <button
                onClick={() => setShowAWGModal(false)}
                className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              متن کانفیگ زیر حاوی پارامترهای اختصاصی دور زدن فیلترینگ (Jc, S1, S2, H1-H4) است. آن را کپی کرده یا به صورت فایل zb-{tunName}.conf دانلود کنید و در اپلیکیشن رسمی <strong>AmneziaWG</strong> ایمپورت نمایید.
            </p>

            {awgLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
                <span className="text-xs">در حال دریافت کانفیگ رمزگذاری‌شده...</span>
              </div>
            ) : (
              <>
                <div className="relative">
                  <pre className="w-full h-56 p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-xs overflow-auto border border-slate-800 dir-ltr text-left selection:bg-emerald-900 selection:text-white">
                    {awgConfigText}
                  </pre>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <a
                    href={`${api.getBaseUrl()}/api/tunnels/${tunId}/amneziawg-config?download=1`}
                    download={`zb-${tunName}.conf`}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-300 dark:border-slate-700"
                  >
                    <Download className="w-4 h-4" />
                    <span>دانلود فایل (.conf)</span>
                  </a>

                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(awgConfigText);
                      setCopiedAWG(true);
                      setTimeout(() => setCopiedAWG(false), 2000);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm shadow-emerald-900/30"
                  >
                    {copiedAWG ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedAWG ? 'کپی شد!' : 'کپی در کلیپ‌بورد'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
