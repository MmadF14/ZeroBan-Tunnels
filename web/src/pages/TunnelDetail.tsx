import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, Forward, TunnelHealth, Role, Method, Proto, ForwardMode } from '../types';
import { HealthBadges } from '../components/HealthBadges';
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
  RotateCw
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
  const [editBackupMethod, setEditBackupMethod] = useState<string>(curTun.backup_method || (curTun as any).BackupMethod || '');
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
    setEditBackupMethod(tunBackupMethod);
    setEditEnabled(tunEnabled);
    setEditError('');
    setShowEditModal(true);
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    setEditError('');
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
        backup_method: (editBackupMethod as Method) || undefined,
        enabled: editEnabled,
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
        <div className="p-5 rounded-2xl bg-[#0f172a] border border-cyan-500/40 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-cyan-400">
              <Link2 className="w-5 h-5" />
              <h4 className="text-sm font-bold text-slate-100">اطلاعات اتصال سرور مقابل (Pairing)</h4>
            </div>
            <button
              onClick={() => setPairLink('')}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Setup Link row */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">لینک پیوند برای وب پنل سرور دیگر:</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={pairLink}
                className="flex-1 bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 font-mono text-xs text-cyan-300 select-all outline-none"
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
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-cyan-400" />
              <span>دستور اجرای مستقیم در ترمینال لینوکس (Linux CLI):</span>
            </label>
            <div className="flex items-center gap-2">
              <div
                dir="ltr"
                className="flex-1 bg-black/60 border border-slate-700/80 rounded-xl px-3.5 py-2.5 font-mono text-xs text-slate-200 select-all overflow-x-auto whitespace-nowrap"
              >
                zeroban pair "{pairLink}"
              </div>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="shrink-0 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow"
              >
                {copiedCmd ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCmd ? 'کپی شد!' : 'کپی دستور'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Info Card */}
      <div className="bg-[#0f172a] border border-slate-800 p-6 rounded-2xl space-y-6 shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-slate-100 font-mono flex items-center gap-2">
                <span>{tunName}</span>
              </h2>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                  tunRole === 'iran'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                }`}
              >
                {tunRole === 'iran' ? 'سرور ایران' : 'سرور خارج'}
              </span>
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                  tunEnabled
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : 'bg-slate-700/40 text-slate-400 border-slate-700'
                }`}
              >
                {tunEnabled ? 'فعال' : 'غیرفعال'}
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono">
              اینترفیس لینوکس: <span className="text-emerald-400">zb-{tunName}</span>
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
          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">نوع حامل (Carrier)</span>
            <span className={`inline-block font-mono text-[11px] px-2 py-0.5 rounded-md border font-semibold ${badge.color}`}>
              {badge.label}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">ساب‌نت تانل</span>
            <span className="font-mono text-slate-200 font-semibold">{tunSubnet}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">پورت ارتباطی</span>
            <span className="font-mono text-slate-200 font-semibold">{tunPort}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">سایز بسته (MTU)</span>
            <span className="font-mono text-slate-200 font-semibold">{tunMtu}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">پروتکل جایگزین (Failover)</span>
            <span className="font-mono text-slate-200 font-semibold">
              {tunBackupMethod || 'هیچ‌کدام'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#131e36] border border-slate-800/80">
            <span className="text-slate-400 block mb-1">دامنه SNI استتار</span>
            <span className="font-mono text-slate-200 font-semibold truncate block">
              {tunSni || 'پیش‌فرض'}
            </span>
          </div>
        </div>
      </div>

      {/* Forwards on this Tunnel */}
      <div className="bg-[#0f172a] border border-slate-800 p-6 rounded-2xl space-y-4 shadow-xl">
        <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>فوروارد پورت‌های این تانل</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">پورت‌هایی که ترافیک آن‌ها از طریق این تانل منتقل می‌شود.</p>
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
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پورت ارتباطی حامل</label>
                  <input
                    type="number"
                    required
                    value={editPort}
                    onChange={(e) => setEditPort(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">پروتکل جایگزین در صورت قطعی (Failover)</label>
                <select
                  value={editBackupMethod}
                  onChange={(e) => setEditBackupMethod(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="">هیچ‌کدام (None)</option>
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
                    <option value="wireguard">wireguard (WireGuard kernel)</option>
                    <option value="6to4">6to4 (6to4)</option>
                    <option value="gre">gre (GRE proto 47)</option>
                    <option value="ipip">ipip (IPIP proto 4)</option>
                    <option value="vxlan">vxlan (VXLAN)</option>
                    <option value="eoip">eoip (EoIP)</option>
                  </optgroup>
                </select>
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
          <div className="bg-[#0f172a] border border-slate-700/80 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-emerald-400">
                <Plus className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-100">افزودن فوروارد پورت</h3>
              </div>
              <button
                onClick={() => setShowAddFwdModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddForward} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">پورت ورودی (ایران)</label>
                  <input
                    type="number"
                    required
                    placeholder="مثال: 443"
                    value={fwdPublicPort}
                    onChange={(e) => setFwdPublicPort(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">پورت مقصد (خارج)</label>
                  <input
                    type="number"
                    required
                    placeholder="پیش‌فرض = همان پورت"
                    value={fwdDestPort}
                    onChange={(e) => setFwdDestPort(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">پروتکل</label>
                  <select
                    value={fwdProto}
                    onChange={(e) => setFwdProto(e.target.value as Proto)}
                    className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">حالت فوروارد</label>
                  <select
                    value={fwdMode}
                    onChange={(e) => setFwdMode(e.target.value as ForwardMode)}
                    className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="preserve-ip">Preserve-IP (حفظ آی‌پی اصلی کاربر)</option>
                    <option value="snat">SNAT (فوروارد ساده NAT)</option>
                  </select>
                </div>
              </div>

              {fwdError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{fwdError}</span>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddFwdModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-xl border border-slate-700 hover:bg-slate-800/60"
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
    </div>
  );
};
