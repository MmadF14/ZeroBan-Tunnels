import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { Tunnel, TunnelHealth, Forward } from '../types';
import { NewTunnelWizard } from './NewTunnelWizard';
import { HealthBadges } from '../components/HealthBadges';
import { EditTunnelModal } from '../components/EditTunnelModal';
import {
  TrafficDistributionBar,
  SwitchToggle,
  getCarrierMeta,
  ModalShell
} from '../components/ui/VisualWidgets';
import { formatBytes, formatRestartInterval } from '../utils/format';
import {
  Network,
  Plus,
  Link2,
  Search,
  Copy,
  Check,
  Terminal,
  Trash2,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  Edit3,
  RotateCw,
  Gamepad2,
  Clock,
  ShieldCheck,
  Activity,
  LayoutGrid,
  List
} from 'lucide-react';

interface TunnelsPageProps {
  onSelectTunnel: (tunnel: Tunnel) => void;
  onNavigate: (tab: string) => void;
}

export const TunnelsPage: React.FC<TunnelsPageProps> = ({ onSelectTunnel }) => {
  const { lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [healthList, setHealthList] = useState<TunnelHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'iran' | 'kharej'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modals state
  const [showNewModal, setShowNewModal] = useState(false);
  const [showPairModal, setShowPairModal] = useState(false);
  const [pairLinkInput, setPairLinkInput] = useState('');
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairError, setPairError] = useState('');

  // Edit modal state
  const [editingTunnel, setEditingTunnel] = useState<Tunnel | null>(null);
  const [editingForwards, setEditingForwards] = useState<Forward[]>([]);

  // Copy feedback state
  const [copiedLinkMap, setCopiedLinkMap] = useState<Record<number, boolean>>({});
  const [copiedCmdMap, setCopiedCmdMap] = useState<Record<number, boolean>>({});
  const [tunnelLinks, setTunnelLinks] = useState<Record<number, string>>({});
  const [restartingId, setRestartingId] = useState<number | null>(null);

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

  const handleCopyLink = async (tun: Tunnel) => {
    const id = tun.id || (tun as any).ID;
    const link = await getTunnelLink(tun);
    if (!link) {
      toast.error(isFA ? 'امکان استخراج لینک اتصال برای این تانل وجود ندارد.' : 'Could not generate pairing link.');
      return;
    }
    navigator.clipboard.writeText(link);
    setCopiedLinkMap((prev) => ({ ...prev, [id]: true }));
    toast.success(isFA ? `لینک zb:// تانل ${tun.name} کپی شد` : `Copied zb:// link for ${tun.name}`);
    setTimeout(() => setCopiedLinkMap((prev) => ({ ...prev, [id]: false })), 2000);
  };

  const handleCopyCmd = async (tun: Tunnel) => {
    const id = tun.id || (tun as any).ID;
    const link = await getTunnelLink(tun);
    if (!link) {
      toast.error(isFA ? 'امکان استخراج دستور لینوکس وجود ندارد.' : 'Could not generate CLI command.');
      return;
    }
    const cmd = `zeroban pair "${link}"`;
    navigator.clipboard.writeText(cmd);
    setCopiedCmdMap((prev) => ({ ...prev, [id]: true }));
    toast.success(isFA ? 'دستور خط فرمان لینوکس کپی شد' : 'Linux CLI pair command copied');
    setTimeout(() => setCopiedCmdMap((prev) => ({ ...prev, [id]: false })), 2000);
  };

  const handleToggleTunnel = async (tun: Tunnel) => {
    const id = tun.id || (tun as any).ID;
    const enabled = tun.enabled ?? (tun as any).Enabled ?? true;
    try {
      await api.updateTunnel(id, { enabled: !enabled });
      toast.success(
        !enabled
          ? isFA
            ? `تانل ${tun.name} فعال شد`
            : `Tunnel ${tun.name} enabled`
          : isFA
          ? `تانل ${tun.name} متوقف شد`
          : `Tunnel ${tun.name} disabled`
      );
      await fetchTunnels();
    } catch (err: any) {
      toast.error(err.message || 'خطا در تغییر وضعیت تانل');
    }
  };

  const handleDeleteTunnel = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = tun.id || (tun as any).ID;
    const name = tun.name || (tun as any).Name || id;
    if (!window.confirm(`آیا از حذف تانل "${name}" اطمینان دارید؟ این عمل غیرقابل بازگشت است.`)) {
      return;
    }
    try {
      await api.deleteTunnel(id);
      toast.info(isFA ? `تانل "${name}" حذف شد` : `Tunnel "${name}" deleted`);
      await fetchTunnels();
    } catch (err: any) {
      toast.error(err.message || 'خطا در حذف تانل');
    }
  };

  const handleRestartTunnel = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = tun.id || (tun as any).ID;
    const name = tun.name || (tun as any).Name || id;
    setRestartingId(id);
    try {
      await api.restartTunnel(id);
      toast.success(isFA ? `موتور تانل "${name}" با موفقیت ری‌استارت شد` : `Tunnel "${name}" restarted`);
      await fetchTunnels();
    } catch (err: any) {
      toast.error(err.message || 'خطا در ری‌استارت تانل');
    } finally {
      setRestartingId(null);
    }
  };

  const handleOpenEdit = async (tun: Tunnel, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTunnel(tun);
    const tunId = tun.id || (tun as any).ID;
    try {
      const fwds = await api.listForwards(tunId);
      setEditingForwards(Array.isArray(fwds) ? fwds : []);
    } catch {
      setEditingForwards([]);
    }
  };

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
      toast.success(isFA ? 'تانل با موفقیت از طریق پیوند اضافه و فعال شد!' : 'Tunnel paired and started!');
    } catch (err: any) {
      setPairError(err.message || 'پیوند اتصال نامعتبر است یا در برقراری ارتباط خطایی رخ داد.');
    } finally {
      setPairingLoading(false);
    }
  };

  const filteredTunnels = (tunnels || []).filter((tun) => {
    if (!tun) return false;
    const s = (search || '').trim().toLowerCase();
    const matchSearch =
      !s ||
      (tun.name || '').toLowerCase().includes(s) ||
      (tun.method || '').toLowerCase().includes(s) ||
      String(tun.port || '').includes(s) ||
      (tun.subnet || '').toLowerCase().includes(s);
    const matchRole = roleFilter === 'all' || tun.role === roleFilter;
    return matchSearch && matchRole;
  });

  const activeTotal = tunnels.filter((x) => x.enabled).length;
  const totalBytes = tunnels.reduce((s, x) => s + (x.rx_bytes || 0) + (x.tx_bytes || 0), 0);

  return (
    <div className="space-y-6">
      {/* Top Hero Ribbon */}
      <div className="bento-card rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shrink-0 shadow-glow-emerald">
            <Network className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                {isFA ? 'مدیریت تانل‌های ارتباطی' : 'Tunnel Fleet Management'}
              </h2>
              <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25">
                {activeTotal}/{tunnels.length} Active
              </span>
              {totalBytes > 0 && (
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border border-cyan-500/20" dir="ltr">
                  {formatBytes(totalBytes)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isFA
                ? 'پایش سلامت چهار لایه (L0–L3)، دریافت پیوند zb://، مدیریت Failover و ویرایش آنی حامل‌ها'
                : 'Monitor L0–L3 health, export zb:// links, configure failover & live-tune carriers'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setShowPairModal(true)}
            className="zb-btn-cyan flex-1 md:flex-none"
          >
            <Link2 className="w-4 h-4" />
            <span>{isFA ? 'اتصال با لینک (Pair)' : 'Pair zb://'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="zb-btn-primary flex-1 md:flex-none"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>{isFA ? 'ساخت تانل جدید' : 'New Tunnel'}</span>
          </button>
        </div>
      </div>

      {/* Filter, Search & View Mode Switcher Toolbar */}
      <div className="bento-card rounded-2xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Role Segmented Filter */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#080d1a] border border-slate-200/80 dark:border-slate-800">
          {[
            { id: 'all', label: isFA ? `همه (${tunnels.length})` : `All (${tunnels.length})` },
            { id: 'iran', label: isFA ? 'سرور ایران' : 'Iran Node' },
            { id: 'kharej', label: isFA ? 'سرور خارج' : 'Foreign Node' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRoleFilter(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                roleFilter === tab.id
                  ? 'bg-white dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 shadow-sm border border-slate-200/60 dark:border-emerald-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Search Input */}
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 rtl:right-3 rtl:left-auto ltr:left-3 ltr:right-auto top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={isFA ? 'جستجوی نام، پروتکل، پورت...' : 'Search name, carrier, port...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="zb-input py-2 pr-9 rtl:pr-9 rtl:pl-3 ltr:pl-9 ltr:pr-3"
            />
          </div>

          {/* Grid / Table View Toggle */}
          <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#080d1a] border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Card Grid"
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Compact Table"
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-800 text-emerald-500 shadow-sm'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Tunnels Content */}
      {loading ? (
        <div className="bento-card rounded-3xl p-14 text-center text-slate-500 dark:text-slate-400 text-xs flex items-center justify-center gap-2.5">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
          <span>{isFA ? 'در حال بارگذاری لیست تانل‌ها...' : 'Loading tunnels...'}</span>
        </div>
      ) : filteredTunnels.length === 0 ? (
        <div className="bento-card rounded-3xl p-12 text-center space-y-4 border-dashed">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-500 mx-auto">
            <Network className="w-7 h-7" />
          </div>
          <div>
            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isFA ? 'هیچ تانلی یافت نشد' : 'No tunnels found'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
              {isFA
                ? 'می‌توانید همین حالا یک تانل ضد فیلترینگ جدید بسازید یا با وارد کردن پیوند zb:// سرور مقابل را متصل کنید.'
                : 'Create a new anti-DPI tunnel or pair an existing peer using a zb:// link.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button type="button" onClick={() => setShowPairModal(true)} className="zb-btn-cyan">
              <Link2 className="w-4 h-4" />
              <span>{isFA ? 'اتصال با لینک zb://' : 'Pair zb://'}</span>
            </button>
            <button type="button" onClick={() => setShowNewModal(true)} className="zb-btn-primary">
              <Plus className="w-4 h-4" />
              <span>{isFA ? 'ساخت تانل جدید' : 'Create Tunnel'}</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'table' ? (
        /* Compact Modern Table View */
        <div className="bento-card rounded-3xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl:text-right ltr:text-left text-xs">
              <thead>
                <tr className="bg-slate-50/90 dark:bg-[#090f1d] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                  <th className="py-3.5 px-4">{isFA ? 'نام تانل' : 'Tunnel'}</th>
                  <th className="py-3.5 px-4">{isFA ? 'نقش' : 'Role'}</th>
                  <th className="py-3.5 px-4">{isFA ? 'پروتکل حامل' : 'Carrier'}</th>
                  <th className="py-3.5 px-4">{isFA ? 'پورت / ساب‌نت' : 'Endpoint'}</th>
                  <th className="py-3.5 px-4">{isFA ? 'سلامت L0-L3' : 'Health'}</th>
                  <th className="py-3.5 px-4">{isFA ? 'ترافیک کل' : 'Traffic'}</th>
                  <th className="py-3.5 px-4 text-center">{isFA ? 'وضعیت' : 'Active'}</th>
                  <th className="py-3.5 px-4 text-center">{isFA ? 'عملیات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {filteredTunnels.map((tun) => {
                  const hlth = healthList.find((h) => h.tunnel_id === tun.id);
                  const meta = getCarrierMeta(tun.method);
                  return (
                    <tr
                      key={tun.id}
                      onClick={() => onSelectTunnel(tun)}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">{tun.name}</td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                            tun.role === 'iran'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30'
                          }`}
                        >
                          {tun.role === 'iran' ? 'ایران' : 'خارج'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${meta.classes}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300" dir="ltr">
                        :{tun.port} • {tun.subnet}
                      </td>
                      <td className="py-3.5 px-4">
                        <HealthBadges
                          l0={hlth?.l0 ?? tun.enabled}
                          l1={hlth?.l1 ?? tun.enabled}
                          l2={hlth?.l2 ?? tun.enabled}
                          l3={hlth?.l3 ?? tun.enabled}
                          compact
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300" dir="ltr">
                        {formatBytes((tun.rx_bytes || 0) + (tun.tx_bytes || 0))}
                      </td>
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <SwitchToggle checked={tun.enabled} onChange={() => handleToggleTunnel(tun)} size="sm" />
                      </td>
                      <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(tun)}
                            title="Copy zb://"
                            className="p-1.5 rounded-lg hover:bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleRestartTunnel(tun, e)}
                            title="Restart"
                            className="p-1.5 rounded-lg hover:bg-amber-500/15 text-amber-500"
                          >
                            <RotateCw className={`w-3.5 h-3.5 ${restartingId === tun.id ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleOpenEdit(tun, e)}
                            title="Edit"
                            className="p-1.5 rounded-lg hover:bg-emerald-500/15 text-emerald-500"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteTunnel(tun, e)}
                            title="Delete"
                            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Modern Bento Card Grid */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredTunnels.map((tun) => {
            const hlth = healthList.find((h) => h.tunnel_id === tun.id);
            const meta = getCarrierMeta(tun.method);
            const isCopiedLink = !!copiedLinkMap[tun.id];
            const isCopiedCmd = !!copiedCmdMap[tun.id];
            const isHealthy = hlth?.healthy ?? tun.enabled;

            return (
              <div
                key={tun.id}
                onClick={() => onSelectTunnel(tun)}
                className="group bento-card bento-card-hover rounded-3xl overflow-hidden cursor-pointer flex flex-col justify-between"
              >
                {/* Top Status Accent Strip */}
                <div
                  className={`h-1 w-full ${
                    !tun.enabled
                      ? 'bg-slate-400/30 dark:bg-slate-700'
                      : isHealthy
                      ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500'
                      : 'bg-gradient-to-r from-amber-400 to-rose-500'
                  }`}
                />

                <div className="p-5 sm:p-6 space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            !tun.enabled
                              ? 'bg-slate-400'
                              : isHealthy
                              ? 'bg-emerald-500 animate-pulse'
                              : 'bg-amber-500'
                          }`}
                        />
                        <h3 className="font-black text-slate-900 dark:text-white text-base font-mono group-hover:text-emerald-500 dark:group-hover:text-emerald-400 transition-colors truncate">
                          {tun.name}
                        </h3>
                        <span
                          className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold border ${
                            tun.role === 'iran'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border-cyan-500/30'
                          }`}
                        >
                          {tun.role === 'iran' ? (isFA ? 'سرور ایران' : 'Iran') : isFA ? 'سرور خارج' : 'Kharej'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[10px] px-2 py-0.5 rounded-md border font-mono font-bold ${meta.classes}`}>
                          {meta.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400" dir="ltr">
                          Port {tun.port} • MTU {tun.mtu || 1420}
                        </span>
                      </div>
                    </div>

                    {/* Switch Toggle + Delete */}
                    <div className="flex items-center gap-2.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <SwitchToggle
                        checked={tun.enabled}
                        onChange={() => handleToggleTunnel(tun)}
                      />
                      <button
                        type="button"
                        onClick={(e) => handleDeleteTunnel(tun, e)}
                        title={isFA ? 'حذف تانل' : 'Delete tunnel'}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 border border-slate-200/80 dark:border-slate-700/70 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Subnet + L0-L3 Health Matrix Box */}
                  <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#080e1c] border border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] text-slate-400 block">{isFA ? 'ساب‌نت تانل' : 'Tunnel CIDR'}</span>
                      <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200" dir="ltr">
                        {tun.subnet}
                      </span>
                    </div>
                    <HealthBadges
                      l0={hlth?.l0 ?? tun.enabled}
                      l1={hlth?.l1 ?? tun.enabled}
                      l2={hlth?.l2 ?? tun.enabled}
                      l3={hlth?.l3 ?? tun.enabled}
                      compact
                    />
                  </div>

                  {/* RX / TX Dual Visual Bar */}
                  <div className="px-1">
                    <TrafficDistributionBar rxBytes={tun.rx_bytes} txBytes={tun.tx_bytes} />
                  </div>

                  {/* Optional Tags: Auto-Restart & Failover */}
                  {(tun.auto_restart || tun.backup_method) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {tun.auto_restart ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-300 border border-amber-500/20 font-medium">
                          <Clock className="w-3 h-3" />
                          <span>{formatRestartInterval(tun.auto_restart)}</span>
                        </span>
                      ) : null}
                      {tun.backup_method ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/20 font-mono">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Failover: {tun.backup_method}</span>
                        </span>
                      ) : null}
                    </div>
                  )}

                  {/* Quick Action Dock */}
                  <div
                    className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-200/80 dark:border-slate-800/80"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleCopyLink(tun)}
                      className="flex-1 py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/70 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                    >
                      {isCopiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-cyan-500" />}
                      <span>{isCopiedLink ? (isFA ? 'کپی شد!' : 'Copied') : 'zb://'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyCmd(tun)}
                      className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800/70 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/70 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                      title="Copy Linux CLI Command"
                    >
                      {isCopiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Terminal className="w-3.5 h-3.5 text-slate-400" />}
                      <span className="hidden sm:inline">{isCopiedCmd ? (isFA ? 'کپی شد' : 'Copied') : 'CLI'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleRestartTunnel(tun, e)}
                      disabled={restartingId === tun.id}
                      className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-amber-500/15 dark:bg-slate-800/70 dark:hover:bg-amber-500/15 text-slate-700 hover:text-amber-600 dark:text-slate-200 dark:hover:text-amber-300 border border-slate-200/80 dark:border-slate-700/70 text-xs font-semibold flex items-center justify-center gap-1 transition-all disabled:opacity-50"
                    >
                      <RotateCw className={`w-3.5 h-3.5 text-amber-500 ${restartingId === tun.id ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline">{isFA ? 'ری‌استارت' : 'Restart'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleOpenEdit(tun, e)}
                      className="py-2 px-2.5 rounded-xl bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800/70 dark:hover:bg-emerald-500/15 text-slate-700 hover:text-emerald-600 dark:text-slate-200 dark:hover:text-emerald-300 border border-slate-200/80 dark:border-slate-700/70 text-xs font-semibold flex items-center justify-center gap-1 transition-all"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="hidden sm:inline">{isFA ? 'ویرایش' : 'Edit'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectTunnel(tun)}
                      className="py-2 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-1 transition-all"
                    >
                      <span>{isFA ? 'جزئیات' : 'Inspect'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: New Tunnel Wizard */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/20 dark:bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden">
          <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col animate-slide-up-fade">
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
      <ModalShell
        open={showPairModal}
        onClose={() => setShowPairModal(false)}
        title={isFA ? 'اتصال تانل با لینک (Pair Tunnel)' : 'Pair Tunnel via zb:// Link'}
        subtitle={isFA ? 'لینک پیوند اختصاصی zb:// ایجاد شده در سرور دیگر را وارد کنید' : 'Paste the zb:// pairing link generated on peer server'}
        icon={<Link2 className="w-5 h-5" />}
      >
        <form onSubmit={handleSubmitPair} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              لینک اتصال (zb:// Link):
            </label>
            <textarea
              rows={4}
              required
              dir="ltr"
              placeholder="zb://eyJuYW1lIjoidDF..."
              value={pairLinkInput}
              onChange={(e) => setPairLinkInput(e.target.value)}
              className="zb-input font-mono text-cyan-700 dark:text-cyan-300 resize-none"
            />
          </div>

          {pairError && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl text-xs text-rose-500 dark:text-rose-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{pairError}</span>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2.5">
            <button type="button" onClick={() => setShowPairModal(false)} className="zb-btn-secondary">
              {isFA ? 'انصراف' : 'Cancel'}
            </button>
            <button type="submit" disabled={pairingLoading || !pairLinkInput.trim()} className="zb-btn-cyan">
              {pairingLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{pairingLoading ? 'در حال اتصال...' : 'اتصال و راه‌اندازی'}</span>
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Modal: Edit Tunnel */}
      <EditTunnelModal
        open={!!editingTunnel}
        tunnel={editingTunnel}
        forwards={editingForwards}
        isFa={isFA}
        onClose={() => setEditingTunnel(null)}
        onSaved={async () => {
          setEditingTunnel(null);
          toast.success(isFA ? 'تغییرات تانل با موفقیت ذخیره شد' : 'Tunnel configuration updated');
          await fetchTunnels();
        }}
      />
    </div>
  );
};
