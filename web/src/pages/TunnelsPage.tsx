import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, TunnelHealth, Role, Method } from '../types';
import { NewTunnelWizard } from './NewTunnelWizard';
import {
  Network,
  Plus,
  Link2,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  Terminal,
  Trash2,
  Power,
  RefreshCw,
  ExternalLink,
  Shield,
  Server,
  AlertCircle,
  X,
  Edit3,
  RotateCw
} from 'lucide-react';

interface TunnelsPageProps {
  onSelectTunnel: (tunnel: Tunnel) => void;
  onNavigate: (tab: string) => void;
}

export const TunnelsPage: React.FC<TunnelsPageProps> = ({ onSelectTunnel, onNavigate }) => {
  const { t } = useLanguage();
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [healthList, setHealthList] = useState<TunnelHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'iran' | 'kharej'>('all');

  // Modals state
  const [showNewModal, setShowNewModal] = useState(false);
  const [showPairModal, setShowPairModal] = useState(false);
  const [pairLinkInput, setPairLinkInput] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairError, setPairError] = useState('');

  // Edit modal state
  const [editingTunnel, setEditingTunnel] = useState<Tunnel | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Role>('iran');
  const [editMethod, setEditMethod] = useState<Method>('udp-aead');
  const [editRemoteIP, setEditRemoteIP] = useState('');
  const [editProfile, setEditProfile] = useState('reverse');
  const [editSubnet, setEditSubnet] = useState('10.88.1.0/30');
  const [editPort, setEditPort] = useState('');
  const [editMtu, setEditMtu] = useState('1420');
  const [editSni, setEditSni] = useState('');
  const [editBackupMethod, setEditBackupMethod] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Copy feedback state
  const [copiedLinkMap, setCopiedLinkMap] = useState<Record<number, boolean>>({});
  const [copiedCmdMap, setCopiedCmdMap] = useState<Record<number, boolean>>({});
  const [tunnelLinks, setTunnelLinks] = useState<Record<number, string>>({});

  const fetchTunnels = async () => {
    try {
      const [tuns, hlth] = await Promise.all([
        api.listTunnels().catch(() => []),
        api.getHealth().catch(() => []),
      ]);
      setTunnels(Array.isArray(tuns) ? tuns : []);
      setHealthList(Array.isArray(hlth) ? hlth : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTunnels();
  }, []);

  // Fetch link for a tunnel on demand or cache
  const getTunnelLink = async (tun: Tunnel): Promise<string> => {
    const id = tun.id || (tun as any).ID;
    if (!id) return '';
    if (tunnelLinks[id]) return tunnelLinks[id];
    try {
      const res = await api.getPairLink(id);
      if (res && res.link) {
        setTunnelLinks((prev) => ({ ...prev, [id]: res.link }));
        return res.link;
      }
    } catch {
      // ignore
    }
    return '';
  };

  // Copy pairing link
  const handleCopyLink = async (tun: Tunnel) => {
    const id = tun.id || (tun as any).ID;
    const link = await getTunnelLink(tun);
    if (!link) {
      alert('امکان استخراج لینک اتصال برای این تانل وجود ندارد.');
      return;
    }
    navigator.clipboard.writeText(link);
    setCopiedLinkMap((prev) => ({ ...prev, [id]: true }));
    setTimeout(() => {
      setCopiedLinkMap((prev) => ({ ...prev, [id]: false }));
    }, 2000);
  };

  // Copy CLI pair command
  const handleCopyCmd = async (tun: Tunnel) => {
    const id = tun.id || (tun as any).ID;
    const link = await getTunnelLink(tun);
    if (!link) {
      alert('امکان استخراج لینک اتصال برای این تانل وجود ندارد.');
      return;
    }
    const cmd = `zeroban pair "${link}"`;
    navigator.clipboard.writeText(cmd);
    setCopiedCmdMap((prev) => ({ ...prev, [id]: true }));
    setTimeout(() => {
      setCopiedCmdMap((prev) => ({ ...prev, [id]: false }));
    }, 2000);
  };

  // Toggle tunnel active/inactive
  const handleToggleTunnel = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = tun.id || (tun as any).ID;
    const enabled = tun.enabled ?? (tun as any).Enabled ?? true;
    try {
      await api.updateTunnel(id, { enabled: !enabled });
      await fetchTunnels();
    } catch (err: any) {
      alert(err.message || 'خطا در تغییر وضعیت تانل');
    }
  };

  // Delete tunnel
  const handleDeleteTunnel = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = tun.id || (tun as any).ID;
    const name = tun.name || (tun as any).Name || id;
    if (!window.confirm(`آیا از حذف تانل "${name}" اطمینان دارید؟ این عمل غیرقابل بازگشت است.`)) {
      return;
    }
    try {
      await api.deleteTunnel(id);
      await fetchTunnels();
    } catch (err: any) {
      alert(err.message || 'خطا در حذف تانل');
    }
  };

  const [restartingId, setRestartingId] = useState<number | null>(null);

  // Restart tunnel
  const handleRestartTunnel = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = tun.id || (tun as any).ID;
    const name = tun.name || (tun as any).Name || id;
    setRestartingId(id);
    try {
      await api.restartTunnel(id);
      alert(`سرویس تانل "${name}" با موفقیت مجدداً راه‌اندازی (Restart) شد.`);
      await fetchTunnels();
    } catch (err: any) {
      alert(err.message || 'خطا در ری‌استارت تانل');
    } finally {
      setRestartingId(null);
    }
  };

  // Open Edit Modal for a tunnel
  const handleOpenEdit = (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTunnel(tun);
    setEditName(tun.name || (tun as any).Name || '');
    setEditRole(tun.role || (tun as any).Role || 'iran');
    setEditMethod(tun.method || (tun as any).Method || 'udp-aead');
    const remIP = (tun as any).active_addr || (tun as any).ActiveAddr || tun.iran_addr || (tun as any).IranAddr || '';
    setEditRemoteIP(remIP);
    setEditProfile((tun as any).profile || (tun as any).Profile || 'reverse');
    setEditSubnet(tun.subnet || (tun as any).Subnet || '10.88.1.0/30');
    setEditPort(String(tun.port || (tun as any).Port || 55443));
    setEditMtu(String(tun.mtu || (tun as any).MTU || 1420));
    setEditSni(tun.sni || (tun as any).SNI || '');
    setEditBackupMethod(tun.backup_method || (tun as any).BackupMethod || '');
    setEditEnabled(tun.enabled ?? (tun as any).Enabled ?? true);
    setEditError('');
  };

  // Save Tunnel Edits
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTunnel) return;
    const id = editingTunnel.id || (editingTunnel as any).ID;
    setSavingEdit(true);
    setEditError('');
    try {
      await api.updateTunnel(id, {
        name: editName.trim() || undefined,
        role: editRole,
        method: editMethod,
        remote_ip: editRemoteIP.trim() || undefined,
        profile: editProfile.trim() || undefined,
        subnet: editSubnet.trim() || undefined,
        port: parseInt(editPort.trim(), 10) || undefined,
        mtu: parseInt(editMtu.trim(), 10) || undefined,
        sni: editSni.trim() || undefined,
        backup_method: (editBackupMethod as Method) || undefined,
        enabled: editEnabled,
      });
      setEditingTunnel(null);
      await fetchTunnels();
    } catch (err: any) {
      setEditError(err.message || 'خطا در بروزرسانی تانل');
    } finally {
      setSavingEdit(false);
    }
  };

  // Submit pair via link
  const handleSubmitPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairLinkInput.trim()) return;
    setPairingLoading(true);
    setPairError('');
    try {
      await api.pairTunnel(pairLinkInput.trim());
      setPairLinkInput('');
      setShowPairModal(false);
      await fetchTunnels();
      alert('تانل با موفقیت از طریق پیوند اضافه و فعال شد!');
    } catch (err: any) {
      setPairError(err.message || 'پیوند اتصال نامعتبر است یا در برقراری ارتباط خطایی رخ داد.');
    } finally {
      setPairingLoading(false);
    }
  };

  // Filtered tunnels
  const filteredTunnels = (tunnels || []).filter((t) => {
    if (!t) return false;
    const s = (search || '').trim().toLowerCase();
    const nameStr = (t.name || '').toLowerCase();
    const methodStr = (t.method || '').toLowerCase();
    const portStr = String(t.port || '');
    const subnetStr = (t.subnet || '').toLowerCase();
    const matchSearch =
      !s ||
      nameStr.includes(s) ||
      methodStr.includes(s) ||
      portStr.includes(s) ||
      subnetStr.includes(s);
    const matchRole = roleFilter === 'all' || t.role === roleFilter;
    return matchSearch && matchRole;
  });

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

  return (
    <div className="space-y-6">
      {/* Page Header with Action Buttons */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-dark-border/60">
        <div>
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Network className="w-5 h-5" />
            </div>
            <span>مدیریت تانل‌ها</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            مشاهده، نظارت و ایجاد تانل‌های رمزگذاری‌شده دوطرفه بین سرورهای ایران و خارج
          </p>
        </div>

        {/* Action Buttons: New Tunnel + Pair with Link */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={() => setShowPairModal(true)}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/80 text-cyan-400 border border-cyan-500/30 hover:border-cyan-500/50 text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-sm shadow-cyan-900/10"
          >
            <Link2 className="w-4 h-4" />
            <span>اتصال با لینک (Pair)</span>
          </button>

          <button
            onClick={() => setShowNewModal(true)}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-900/30"
          >
            <Plus className="w-4 h-4" />
            <span>ساخت تانل جدید</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-dark-surface/60 p-3 rounded-2xl border border-dark-border">
        {/* Role tabs */}
        <div className="flex items-center gap-1 bg-dark-bg p-1 rounded-xl border border-dark-border/80">
          <button
            onClick={() => setRoleFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              roleFilter === 'all'
                ? 'bg-emerald-500/20 text-emerald-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            همه ({tunnels.length})
          </button>
          <button
            onClick={() => setRoleFilter('iran')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              roleFilter === 'iran'
                ? 'bg-emerald-500/20 text-emerald-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور ایران
          </button>
          <button
            onClick={() => setRoleFilter('kharej')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              roleFilter === 'kharej'
                ? 'bg-cyan-500/20 text-cyan-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            سرور خارج
          </button>
        </div>

        {/* Search */}
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-500 absolute right-3 rtl:right-3 rtl:left-auto top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="جستجوی نام، پورت، ساب‌نت..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-dark-bg border border-dark-border/80 rounded-xl pr-9 rtl:pr-9 rtl:pl-3 pl-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
          />
        </div>
      </div>

      {/* Tunnels List / Cards */}
      {loading ? (
        <div className="p-12 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
          <span>در حال دریافت لیست تانل‌ها...</span>
        </div>
      ) : filteredTunnels.length === 0 ? (
        <div className="bg-dark-surface/40 border border-dashed border-dark-border rounded-2xl p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400 mx-auto">
            <Network className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-base font-bold text-slate-200">هیچ تانلی یافت نشد</h4>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
              برای راه‌اندازی ارتباط امن و دوطرفه بین سرورها، می‌توانید یک تانل جدید ایجاد کنید یا با داشتن لینک zb:// سرور دیگر را متصل کنید.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              onClick={() => setShowPairModal(true)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-cyan-500/30 text-xs font-semibold flex items-center gap-2"
            >
              <Link2 className="w-4 h-4" />
              <span>اتصال با لینک zb://</span>
            </button>
            <button
              onClick={() => setShowNewModal(true)}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 shadow-md shadow-emerald-900/30"
            >
              <Plus className="w-4 h-4" />
              <span>ساخت تانل جدید</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTunnels.map((tun) => {
            const hlth = healthList.find((h) => h.tunnel_id === tun.id);
            const badge = getMethodBadge(tun.method);
            const isCopiedLink = !!copiedLinkMap[tun.id];
            const isCopiedCmd = !!copiedCmdMap[tun.id];

            return (
              <div
                key={tun.id}
                onClick={() => onSelectTunnel(tun)}
                className="group bg-[#0f172a] hover:bg-[#131e36] border border-slate-800 hover:border-slate-700 rounded-2xl p-5 transition-all shadow-lg hover:shadow-xl cursor-pointer space-y-4"
              >
                {/* Header: Name, Role Badge, Enabled Switch */}
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-slate-100 text-base font-mono group-hover:text-emerald-400 transition-colors">
                        {tun.name}
                      </h3>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                          tun.role === 'iran'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                        }`}
                      >
                        {tun.role === 'iran' ? 'سرور ایران' : 'سرور خارج'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`text-[10px] px-2 py-0.5 rounded-md border font-mono ${badge.color}`}>
                        {badge.label}
                      </span>
                      <span className="text-slate-500 text-[11px] font-mono">
                        Port: {tun.port}
                      </span>
                    </div>
                  </div>

                  {/* Status & Power Toggle */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => handleToggleTunnel(tun, e)}
                      title={tun.enabled ? 'غیرفعال‌سازی تانل' : 'فعال‌سازی تانل'}
                      className={`p-2 rounded-xl border transition-colors ${
                        tun.enabled
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                          : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                      }`}
                    >
                      <Power className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteTunnel(tun, e)}
                      title="حذف تانل"
                      className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-500/10 text-slate-400 hover:text-rose-400 border border-slate-700/80 hover:border-rose-500/30 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Subnet & Network info */}
                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-900/60 p-3 rounded-xl border border-slate-800/80">
                  <div>
                    <span className="text-slate-500 block text-[11px]">ساب‌نت ارتباطی:</span>
                    <span className="font-mono text-slate-200 font-semibold">{tun.subnet}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">وضعیت سلامت:</span>
                    <span className="font-semibold flex items-center gap-1.5 mt-0.5">
                      {hlth?.healthy ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          <span className="text-emerald-400 text-xs">عملیاتی (سالم)</span>
                        </>
                      ) : tun.enabled ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-amber-400" />
                          <span className="text-amber-400 text-xs">در انتظار ترافیک</span>
                        </>
                      ) : (
                        <>
                          <span className="w-2 h-2 rounded-full bg-slate-500" />
                          <span className="text-slate-400 text-xs">غیرفعال</span>
                        </>
                      )}
                    </span>
                  </div>
                </div>

                {/* Quick Action Buttons: Copy Link & Copy CLI & Edit & Details */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(tun)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-xs flex items-center justify-center gap-1.5 transition-colors font-medium"
                    title="کپی لینک zb:// برای راه‌اندازی سرور مقابل"
                  >
                    {isCopiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                    <span>{isCopiedLink ? 'کپی شد!' : 'لینک zb://'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyCmd(tun)}
                    className="py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-xs flex items-center justify-center gap-1.5 transition-colors font-medium"
                    title="کپی دستور zeroban pair برای لینوکس"
                  >
                    {isCopiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Terminal className="w-3.5 h-3.5 text-slate-400" />}
                    <span>{isCopiedCmd ? 'کپی شد!' : 'دستور لینوکس'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleRestartTunnel(tun, e)}
                    disabled={restartingId === tun.id}
                    className="py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-amber-500/10 text-slate-200 hover:text-amber-400 border border-slate-700 hover:border-amber-500/30 text-xs flex items-center justify-center gap-1 transition-colors font-medium disabled:opacity-50"
                    title="راه‌اندازی مجدد (Restart) سرویس موتور تانل"
                  >
                    <RotateCw className={`w-3.5 h-3.5 text-amber-400 ${restartingId === tun.id ? 'animate-spin' : ''}`} />
                    <span>{restartingId === tun.id ? 'در حال اجرا...' : 'ری‌استارت'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleOpenEdit(tun, e)}
                    className="py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-emerald-500/10 text-slate-200 hover:text-emerald-400 border border-slate-700 hover:border-emerald-500/30 text-xs flex items-center justify-center gap-1 transition-colors font-medium"
                    title="ویرایش مشخصات این تانل"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>ویرایش</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectTunnel(tun)}
                    className="py-1.5 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs flex items-center justify-center gap-1 transition-colors"
                  >
                    <span>جزئیات</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: New Tunnel Wizard */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <div className="relative w-full max-w-2xl max-h-[90vh] flex flex-col">
            <NewTunnelWizard
              onComplete={() => {
                setShowNewModal(false);
                fetchTunnels();
              }}
              onCancel={() => setShowNewModal(false)}
            />
          </div>
        </div>
      )}

      {/* Modal: Pair with zb:// Link */}
      {showPairModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative w-full max-w-lg bg-[#0f172a] border border-slate-800 rounded-2xl shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                  <Link2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-100">اتصال تانل با لینک (Pair Tunnel)</h3>
                  <p className="text-xs text-slate-400">لینک پیوند اختصاصی zb:// ایجاد شده در سرور دیگر را وارد کنید</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPairModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitPair} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  لینک اتصال (zb:// Link):
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="zb://eyJuYW1lIjoidDF... یا متن کامل لینک"
                  value={pairLinkInput}
                  onChange={(e) => setPairLinkInput(e.target.value)}
                  className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl p-3 text-xs text-cyan-300 font-mono placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {pairError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{pairError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowPairModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={pairingLoading || !pairLinkInput.trim()}
                  className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-lg shadow-cyan-900/30"
                >
                  {pairingLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{pairingLoading ? 'در حال اتصال...' : 'اتصال و راه‌اندازی تانل'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Tunnel */}
      {editingTunnel && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative w-full max-w-xl my-8 bg-white dark:bg-[#0b1329] border border-slate-200 dark:border-slate-700/80 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-emerald-500">
                <Edit3 className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">ویرایش تانل {editName}</h3>
              </div>
              <button
                onClick={() => setEditingTunnel(null)}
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
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">نقش سرور (Role)</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as Role)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="iran">سرور ایران (Iran)</option>
                    <option value="kharej">سرور خارج (Kharej)</option>
                  </select>
                </div>
              </div>

              {/* Remote IP & Direction (Profile) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    آدرس سرور مقابل (Remote IP)
                  </label>
                  <input
                    type="text"
                    placeholder="198.51.100.10 یا kharej.example.com"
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

              {/* SNI Camouflage: ONLY shown if protocol requires/supports SNI */}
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
                  <p className="text-[10px] text-slate-500 mt-1">
                    فیلترینگ ترافیک را به عنوان ارتباط امن با این دامنه شناسایی می‌کند.
                  </p>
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
                  id="pageEditEnabledToggle"
                  checked={editEnabled}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500 focus:ring-emerald-500 bg-slate-100 dark:bg-[#131e36] border-slate-300 dark:border-slate-700"
                />
                <label htmlFor="pageEditEnabledToggle" className="text-xs text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
                  فعال بودن تانل در داده‌خوان (Enabled)
                </label>
              </div>

              {editError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-500 dark:text-rose-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingTunnel(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-lg shadow-emerald-900/30"
                >
                  {savingEdit && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{savingEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
