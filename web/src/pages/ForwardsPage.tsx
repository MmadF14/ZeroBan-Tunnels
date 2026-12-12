import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { Forward, Tunnel, Proto, ForwardMode, PreviewResponse } from '../types';
import { ModalShell } from '../components/ui/VisualWidgets';
import {
  ArrowLeftRight,
  Plus,
  Trash2,
  CheckCircle2,
  Eye,
  AlertCircle,
  Zap,
  RefreshCw,
  Layers,
  ShieldCheck,
  Search,
  Globe,
  Gamepad2
} from 'lucide-react';

export const ForwardsPage: React.FC = () => {
  const { lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [forwards, setForwards] = useState<Forward[]>([]);
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTunnelId, setFilterTunnelId] = useState<number | 'all'>('all');
  const [search, setSearch] = useState('');

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [tunnelId, setTunnelId] = useState<number>(0);
  const [publicPort, setPublicPort] = useState<number>(443);
  const [destPort, setDestPort] = useState<number>(443);
  const [targetAddr, setTargetAddr] = useState('');
  const [targetPort, setTargetPort] = useState<number>(0);
  const [proto, setProto] = useState<Proto>('tcp');
  const [mode, setMode] = useState<ForwardMode>('preserve-ip');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);

  const [portWarning, setPortWarning] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = async () => {
    try {
      const [fwds, tuns] = await Promise.all([api.listForwards(), api.listTunnels()]);
      const safeFwds = Array.isArray(fwds) ? fwds : [];
      const safeTuns = Array.isArray(tuns) ? tuns : [];
      setForwards(safeFwds);
      setTunnels(safeTuns);
      if (safeTuns.length > 0 && tunnelId === 0) {
        setTunnelId(safeTuns[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCheckPort = async (p: number) => {
    if (!p || p < 1 || p > 65535) {
      setPortWarning('');
      return;
    }
    try {
      const res = await api.checkPort(p);
      if (res && res.in_use) {
        setPortWarning(res.message || `هشدار: پورت ${p} ممکن است روی این سرور اشغال باشد.`);
      } else {
        setPortWarning('');
      }
    } catch {
      setPortWarning('');
    }
  };

  const handlePreset = (pub: number, dest: number, pr: Proto = 'tcp') => {
    setPublicPort(pub);
    setDestPort(dest);
    setProto(pr);
    setPreview(null);
    setPortWarning('');
    setErrorMsg('');
    setShowModal(true);
    handleCheckPort(pub);
  };

  const handlePreview = async () => {
    setErrorMsg('');
    try {
      const res = await api.preview('create_forward', {
        forward: {
          tunnel_id: tunnelId,
          proto,
          public_port: publicPort,
          dest_port: destPort,
          target_addr: targetAddr.trim() || undefined,
          target_port: targetPort > 0 ? targetPort : undefined,
          mode,
          enabled: true,
        },
      });
      setPreview(res);
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در پیش‌نمایش فوروارد پورت');
    }
  };

  const handleApply = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await api.apply('create_forward', {
        forward: {
          tunnel_id: tunnelId,
          proto,
          public_port: publicPort,
          dest_port: destPort,
          target_addr: targetAddr.trim() || undefined,
          target_port: targetPort > 0 ? targetPort : undefined,
          mode,
          enabled: true,
        },
      });
      setShowModal(false);
      setPreview(null);
      setTargetAddr('');
      setTargetPort(0);
      toast.success(isFA ? `قانون فوروارد پورت ${publicPort} فعال شد` : `Port forward ${publicPort} applied`);
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در ثبت فوروارد پورت');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('آیا از حذف این فوروارد پورت مطمئن هستید؟')) return;
    try {
      await api.deleteForward(id);
      toast.info(isFA ? 'فوروارد پورت حذف شد' : 'Port forward removed');
      loadData();
    } catch (err: any) {
      toast.error(err.message || 'خطا در حذف فوروارد پورت');
    }
  };

  const filteredForwards = forwards.filter((f) => {
    if (filterTunnelId !== 'all' && f.tunnel_id !== filterTunnelId) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        String(f.public_port).includes(q) ||
        String(f.dest_port).includes(q) ||
        f.proto.toLowerCase().includes(q) ||
        (f.target_addr || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const presets = [
    { pub: 443, dest: 443, proto: 'tcp' as Proto, name: 'VLESS / Reality', tag: '443 ➔ 443', color: 'text-emerald-500', icon: ShieldCheck },
    { pub: 2053, dest: 2053, proto: 'tcp' as Proto, name: 'Cloudflare CDN', tag: '2053 ➔ 2053', color: 'text-cyan-500', icon: Globe },
    { pub: 80, dest: 80, proto: 'tcp' as Proto, name: 'HTTP / ACME SSL', tag: '80 ➔ 80', color: 'text-amber-500', icon: Zap },
    { pub: 8443, dest: 8443, proto: 'tcp' as Proto, name: 'Reality Alt', tag: '8443 ➔ 8443', color: 'text-indigo-500', icon: Layers },
    { pub: 7777, dest: 7777, proto: 'udp' as Proto, name: 'Gaming / Voice UDP', tag: '7777 ➔ 7777', color: 'text-rose-500', icon: Gamepad2 },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Header Card */}
      <div className="bento-card rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-emerald-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-500 dark:text-indigo-400 shrink-0">
            <ArrowLeftRight className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
              {isFA ? 'موتور پورت فورواردینگ کرنل (nftables / Preserve-IP)' : 'Kernel Port Forwarding Engine'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isFA
                ? 'هدایت شفاف ترافیک کاربران از سرور ایران به سرور خارج با حفظ کامل آی‌پی واقعی کلاینت و پشتیبانی از رله چندمرحله‌ای'
                : 'Zero-copy kernel packet forwarding with client IP preservation and multi-hop chaining'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setPreview(null);
            setPortWarning('');
            setErrorMsg('');
            setShowModal(true);
          }}
          className="zb-btn-primary w-full sm:w-auto"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{isFA ? 'افزودن فوروارد جدید' : 'Add Port Forward'}</span>
        </button>
      </div>

      {/* 1-Click Quick Preset Cards */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 px-1 text-xs font-bold text-slate-600 dark:text-slate-300">
          <Zap className="w-4 h-4 text-amber-500" />
          <span>{isFA ? 'الگوهای آماده یک‌کلیکی سرویس‌های پرکاربرد:' : 'One-Click Service Presets:'}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {presets.map((p) => {
            const Icon = p.icon;
            return (
              <button
                key={`${p.pub}-${p.proto}`}
                type="button"
                onClick={() => handlePreset(p.pub, p.dest, p.proto)}
                className="bento-card bento-card-hover rounded-2xl p-3.5 text-right rtl:text-right ltr:text-left group transition-all"
              >
                <div className="flex items-center justify-between mb-2">
                  <Icon className={`w-4 h-4 ${p.color}`} />
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                    {p.proto}
                  </span>
                </div>
                <div className={`font-mono font-extrabold text-xs ${p.color}`} dir="ltr">
                  {p.tag}
                </div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                  {p.name}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & Forwards Table Bento Card */}
      <div className="bento-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
          {/* Tunnel Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setFilterTunnelId('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                filterTunnelId === 'all'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400'
              }`}
            >
              {isFA ? `همه قوانین (${forwards.length})` : `All Rules (${forwards.length})`}
            </button>
            {tunnels.map((tun) => (
              <button
                key={tun.id}
                type="button"
                onClick={() => setFilterTunnelId(tun.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold whitespace-nowrap transition-all ${
                  filterTunnelId === tun.id
                    ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30'
                    : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400'
                }`}
              >
                {tun.name}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 rtl:right-3 rtl:left-auto ltr:left-3 ltr:right-auto top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={isFA ? 'جستجوی شماره پورت...' : 'Filter port...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="zb-input py-1.5 pr-8 rtl:pr-8 rtl:pl-3 ltr:pl-8 ltr:pr-3"
            />
          </div>
        </div>

        {loading ? (
          <div className="text-center py-12 text-slate-400 text-xs flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
            <span>در حال بارگذاری قوانین فوروارد...</span>
          </div>
        ) : filteredForwards.length === 0 ? (
          <div className="text-center py-12 text-slate-500 dark:text-slate-400 text-xs space-y-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
              <ArrowLeftRight className="w-6 h-6" />
            </div>
            <div>
              <p className="font-bold text-slate-700 dark:text-slate-300">هنوز پورت فورواردی در این نما ثبت نشده است</p>
              <p className="text-[11px] text-slate-400 mt-1">
                از الگوهای آماده بالا یا دکمه «افزودن فوروارد جدید» استفاده کنید.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right rtl:text-right ltr:text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                  <th className="pb-3 px-3">تانل حامل</th>
                  <th className="pb-3 px-3">مسیر جریان ترافیک (Flow)</th>
                  <th className="pb-3 px-3">پروتکل</th>
                  <th className="pb-3 px-3">معماری NAT</th>
                  <th className="pb-3 px-3">وضعیت</th>
                  <th className="pb-3 px-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/60 font-mono">
                {filteredForwards.map((f) => {
                  const tun = tunnels.find((x) => x.id === f.tunnel_id);
                  return (
                    <tr key={f.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors">
                      <td className="py-3.5 px-3">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200">
                          {tun?.name || `tun-${f.tunnel_id}`}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 font-bold">
                        <div className="inline-flex flex-wrap items-center gap-2" dir="ltr">
                          <span className="text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 px-2.5 py-0.5 rounded-lg border border-emerald-500/25">
                            Iran :{f.public_port}
                          </span>
                          <span className="text-slate-400">━━▶</span>
                          <span className="text-cyan-600 dark:text-cyan-300 bg-cyan-500/10 px-2.5 py-0.5 rounded-lg border border-cyan-500/25">
                            Kharej :{f.dest_port}
                          </span>
                          {f.target_addr && (
                            <span className="text-purple-600 dark:text-purple-300 bg-purple-500/10 px-2 py-0.5 rounded-lg border border-purple-500/25 text-[10px]">
                              Relay ➔ {f.target_addr}:{f.target_port || f.dest_port}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 uppercase font-bold text-slate-600 dark:text-slate-300">{f.proto}</td>

                      <td className="py-3.5 px-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-sans font-semibold border ${
                            f.mode === 'preserve-ip'
                              ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border-indigo-500/25'
                              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/25'
                          }`}
                        >
                          {f.mode === 'preserve-ip' ? 'Preserve-IP' : 'SNAT'}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 font-sans text-emerald-600 dark:text-emerald-400 font-bold">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>فعال</span>
                        </span>
                      </td>

                      <td className="py-3.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleDelete(f.id)}
                          className="p-1.5 rounded-xl hover:bg-rose-500/15 text-slate-400 hover:text-rose-500 transition-colors"
                          title="حذف فوروارد"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Forward Modal with Preview/Apply */}
      <ModalShell
        open={showModal}
        onClose={() => setShowModal(false)}
        title="افزودن پورت فوروارد جدید"
        subtitle="پیش‌نمایش و اعمال قوانین کرنل بدون قطعی ترافیک"
        icon={<Plus className="w-5 h-5" />}
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
              انتخاب تانل حامل (Tunnel Carrier)
            </label>
            <select
              value={tunnelId}
              onChange={(e) => {
                setTunnelId(Number(e.target.value));
                setPreview(null);
              }}
              className="zb-input font-mono"
            >
              {tunnels.map((tun) => (
                <option key={tun.id} value={tun.id}>
                  {tun.name} ({tun.role === 'iran' ? 'ایران' : 'خارج'} • {tun.method} • :{tun.port})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                پورت ورودی ایران (Public)
              </label>
              <input
                type="number"
                value={publicPort}
                onChange={(e) => {
                  setPublicPort(Number(e.target.value));
                  setPreview(null);
                  if (portWarning) setPortWarning('');
                }}
                onBlur={() => handleCheckPort(publicPort)}
                className={`zb-input font-mono ${portWarning ? '!border-amber-500' : ''}`}
              />
              {portWarning && (
                <div className="mt-1 text-[11px] text-amber-500 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{portWarning}</span>
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                پورت مقصد خارج (Dest)
              </label>
              <input
                type="number"
                value={destPort}
                onChange={(e) => {
                  setDestPort(Number(e.target.value));
                  setPreview(null);
                }}
                className="zb-input font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">پروتکل</label>
              <select
                value={proto}
                onChange={(e) => {
                  setProto(e.target.value as Proto);
                  setPreview(null);
                }}
                className="zb-input font-mono uppercase"
              >
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">معماری فوروارد</label>
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as ForwardMode);
                  setPreview(null);
                }}
                className="zb-input"
              >
                <option value="preserve-ip">Preserve-IP (حفظ IP کاربر)</option>
                <option value="snat">SNAT (استاندارد)</option>
              </select>
            </div>
          </div>

          {/* Multi-Hop Relay */}
          <div className="p-3.5 rounded-2xl bg-purple-500/[0.06] border border-purple-500/20 space-y-2">
            <label className="text-xs font-bold text-purple-700 dark:text-purple-300 block">
              رله زنجیره‌ای چند مقصدی (Multi-Hop Relay - اختیاری)
            </label>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <input
                  type="text"
                  dir="ltr"
                  placeholder="Target IP (e.g. 10.88.2.2)"
                  value={targetAddr}
                  onChange={(e) => {
                    setTargetAddr(e.target.value);
                    setPreview(null);
                  }}
                  className="zb-input font-mono py-2"
                />
              </div>
              <div>
                <input
                  type="number"
                  dir="ltr"
                  placeholder="Port"
                  value={targetPort || ''}
                  onChange={(e) => {
                    setTargetPort(Number(e.target.value));
                    setPreview(null);
                  }}
                  className="zb-input font-mono py-2"
                />
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {preview && (
            <div className="p-4 rounded-2xl bg-[#060a14] border border-emerald-500/30 space-y-2 text-xs animate-slide-up-fade">
              <p className="font-bold text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>{preview.description}</span>
              </p>
              <div className="space-y-1 font-mono text-[11px] text-slate-300" dir="ltr">
                {preview.changes.map((c, i) => (
                  <div key={i} className="text-cyan-300">+ {c}</div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setShowModal(false)} className="zb-btn-secondary">
              انصراف
            </button>

            {!preview ? (
              <button type="button" onClick={handlePreview} className="zb-btn-cyan">
                <Eye className="w-4 h-4" />
                <span>پیش‌نمایش قوانین nftables</span>
              </button>
            ) : (
              <button type="button" disabled={submitting} onClick={handleApply} className="zb-btn-primary px-6">
                {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
                <span>اعمال و فعال‌سازی</span>
              </button>
            )}
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
