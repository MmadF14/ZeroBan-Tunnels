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
  X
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
      default:
        return { label: 'UDP-AEAD (Anti-DPI)', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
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

                {/* Quick Action Buttons: Copy Link & Copy CLI */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(tun)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-xs flex items-center justify-center gap-1.5 transition-colors font-medium"
                    title="کپی لینک zb:// برای راه‌اندازی سرور مقابل"
                  >
                    {isCopiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                    <span>{isCopiedLink ? 'کپی شد!' : 'کپی لینک zb://'}</span>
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
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative w-full max-w-2xl my-8">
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
    </div>
  );
};
