import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Forward, Tunnel, Proto, ForwardMode, PreviewResponse } from '../types';
import {
  ArrowLeftRight,
  Plus,
  Trash2,
  CheckCircle2,
  Eye,
  Shield,
  AlertCircle,
  HelpCircle,
  Zap,
  Server,
  Layers,
  Check,
  RefreshCw,
  X,
  Radio,
  ArrowRight,
  Info
} from 'lucide-react';

export const ForwardsPage: React.FC = () => {
  const { t } = useLanguage();
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [loading, setLoading] = useState(true);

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

  // Port Conflict & Validation State
  const [portWarning, setPortWarning] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = async () => {
    try {
      const [fwds, tuns] = await Promise.all([
        api.listForwards(),
        api.listTunnels(),
      ]);
      setForwards(Array.isArray(fwds) ? fwds : []);
      setTunnels(Array.isArray(tuns) ? tuns : []);
      if (tuns.length > 0 && tunnelId === 0) {
        setTunnelId(tuns[0].id);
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
        setPortWarning(res.message || `هشدار: پورت ${p} ممکن است روی این سرور یا در تانل دیگری در حال استفاده باشد.`);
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
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در ثبت فوروارد پورت');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('آیا از حذف این فوروارد پورت مطمئن هستید؟ ترافیک این پورت بلافاصله قطع خواهد شد.')) return;
    try {
      await api.deleteForward(id);
      loadData();
    } catch (err: any) {
      alert(err.message || 'خطا در حذف فوروارد پورت');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5 text-emerald-500 dark:text-emerald-400" />
            <span>مدیریت پورت فورواردینگ (Port Forwarding)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            هدایت خودکار ترافیک ورودی کاربران در سرور ایران به مقصد مورد نظر در سرور خارج از طریق بستر تانل امن.
          </p>
        </div>

        <button
          onClick={() => {
            setPreview(null);
            setPortWarning('');
            setErrorMsg('');
            setShowModal(true);
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md shadow-emerald-900/30 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>افزودن پورت فوروارد جدید</span>
        </button>
      </div>

      {/* Visual Flow & Explanation Architecture Banner */}
      <div className="bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-blue-500/10 border border-emerald-500/20 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              پورت فوروارد چیست و چگونه کار می‌کند؟
            </h3>
          </div>
          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold border border-emerald-500/30">
            معماری ترافیک کاربران
          </span>
        </div>

        {/* Step-by-Step Flow Chart */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {/* Step 1 */}
          <div className="p-3.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-mono flex items-center justify-center font-bold">1</span>
                <span>سرور ایران (Public Port)</span>
              </span>
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded">
                پورت ورودی
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              کاربران (از طریق اپلیکیشن‌هایی مثل V2Ray، کلاینت یا مرورگر) به IP سرور ایران و این پورت ورودی (مثلاً <strong>443</strong>) متصل می‌شوند.
            </p>
          </div>

          {/* Step 2 */}
          <div className="p-3.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 text-[11px] font-mono flex items-center justify-center font-bold">2</span>
                <span>بستر تانل امن ZeroBan</span>
              </span>
              <span className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded">
                رمزگذاری ضد DPI
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              داده‌ها در لایه هسته (eBPF / nftables) بسته‌بندی شده و بدون افت سرعت از کانال امن تانل به سرور خارج ارسال می‌شوند.
            </p>
          </div>

          {/* Step 3 */}
          <div className="p-3.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-600 dark:text-purple-400 text-[11px] font-mono flex items-center justify-center font-bold">3</span>
                <span>سرور خارج (Dest Port)</span>
              </span>
              <span className="text-[10px] font-mono text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded">
                تحویل به سرویس
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              ترافیک دقیقاً به پورت مقصد در سرور خارج (یا پنل فیلترشکن، وب‌سرور یا پراکسی) تحویل داده می‌شود (همراه با حفظ کامل IP واقعی کلاینت).
            </p>
          </div>
        </div>

        {/* Quick Presets Bar */}
        <div className="pt-2 border-t border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 text-[11px]">
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>پیکربندی سریع (یک‌کلیکی) برای سرویس‌های پرکاربرد:</span>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handlePreset(443, 443, 'tcp')}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] flex items-center gap-1.5 transition-colors shadow-sm"
              title="مناسب برای VLESS، Reality و کانفیگ‌های امنیتی استاندارد"
            >
              <span className="text-emerald-500 font-bold">443 ➔ 443</span>
              <span className="text-slate-400 font-sans text-[10px]">(VLESS/Reality)</span>
            </button>
            <button
              onClick={() => handlePreset(2053, 2053, 'tcp')}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-cyan-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] flex items-center gap-1.5 transition-colors shadow-sm"
              title="مناسب برای WebSocket و CDN کلودفلر"
            >
              <span className="text-cyan-500 font-bold">2053 ➔ 2053</span>
              <span className="text-slate-400 font-sans text-[10px]">(Cloudflare CDN)</span>
            </button>
            <button
              onClick={() => handlePreset(80, 80, 'tcp')}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] flex items-center gap-1.5 transition-colors shadow-sm"
              title="پورت استاندارد وب و گواهی SSL"
            >
              <span className="text-amber-500 font-bold">80 ➔ 80</span>
              <span className="text-slate-400 font-sans text-[10px]">(HTTP/SSL)</span>
            </button>
            <button
              onClick={() => handlePreset(8443, 8443, 'tcp')}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] flex items-center gap-1.5 transition-colors shadow-sm"
              title="پورت کمکی Reality یا Shadowsocks"
            >
              <span className="text-purple-500 font-bold">8443 ➔ 8443</span>
              <span className="text-slate-400 font-sans text-[10px]">(Reality Alt)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Forwards Table */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm dark:shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800/80">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              لیست فورواردهای فعال سیستم ({forwards.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              مسیرهای فعال هدایت ترافیک پورت‌ها از سرور ایران به سرور خارج
            </p>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-10 text-slate-400 text-xs flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
            <span>در حال بارگذاری لیست فورواردها...</span>
          </div>
        ) : forwards.length === 0 ? (
          <div className="text-center py-10 text-slate-500 dark:text-slate-400 text-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <p className="font-semibold text-slate-700 dark:text-slate-300">هنوز هیچ پورت فورواردی تعریف نشده است</p>
              <p className="text-[11px] text-slate-400 mt-1">
                برای عبور دادن ترافیک کاربران از سرور ایران به خارج، از دکمه «افزودن پورت فوروارد جدید» یا دکمه‌های سریع بالا استفاده کنید.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="pb-3 px-3">تانل واسط</th>
                  <th className="pb-3 px-3">جریان انتقال پورت (Flow)</th>
                  <th className="pb-3 px-3">پروتکل</th>
                  <th className="pb-3 px-3">حالت فوروارد</th>
                  <th className="pb-3 px-3">وضعیت</th>
                  <th className="pb-3 px-3 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/40 font-mono">
                {forwards.map((f) => {
                  const tun = tunnels.find((t) => t.id === f.tunnel_id);
                  return (
                    <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors text-slate-800 dark:text-slate-200">
                      <td className="py-3 px-3 font-sans font-medium text-slate-900 dark:text-slate-200">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                          {tun?.name || `تانل ${f.tunnel_id}`}
                        </span>
                      </td>

                      {/* Visual Flow representation */}
                      <td className="py-3 px-3 font-semibold">
                        <div className="flex items-center gap-2">
                          <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                            ایران: {f.public_port}
                          </span>
                          <span className="text-slate-400 font-sans text-xs">➔</span>
                          <span className="text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                            خارج: {f.dest_port}
                          </span>
                          {f.target_addr && (
                            <span className="text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded border border-purple-500/20 text-[10px]">
                              رله نهایی: {f.target_addr}:{f.target_port || f.dest_port}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 uppercase text-slate-500 dark:text-slate-400">
                        {f.proto}
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-sans ${
                            f.mode === 'preserve-ip'
                              ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
                              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                          }`}
                        >
                          {f.mode === 'preserve-ip' ? 'حفظ IP کاربر (Preserve-IP)' : 'SNAT ساده'}
                        </span>
                      </td>

                      <td className="py-3 px-3 font-sans text-emerald-600 dark:text-emerald-400">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>فعال</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 text-left">
                        <button
                          onClick={() => handleDelete(f.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-500/10 text-slate-400 hover:text-rose-500 transition-colors"
                          title="حذف فوروارد پورت"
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

      {/* Add Forward Modal with Conflict Check & Presets */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-[#0f172a] p-6 rounded-2xl space-y-4 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <Plus className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  افزودن پورت فوروارد جدید
                </h3>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick preset selector inside modal */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-[11px] text-slate-500 whitespace-nowrap">پیش‌تنظیم:</span>
              <button
                type="button"
                onClick={() => { setPublicPort(443); setDestPort(443); setProto('tcp'); handleCheckPort(443); }}
                className="px-2 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              >
                443 ➔ 443
              </button>
              <button
                type="button"
                onClick={() => { setPublicPort(2053); setDestPort(2053); setProto('tcp'); handleCheckPort(2053); }}
                className="px-2 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-slate-800 hover:bg-cyan-50 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              >
                2053 ➔ 2053
              </button>
              <button
                type="button"
                onClick={() => { setPublicPort(80); setDestPort(80); setProto('tcp'); handleCheckPort(80); }}
                className="px-2 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              >
                80 ➔ 80
              </button>
              <button
                type="button"
                onClick={() => { setPublicPort(8443); setDestPort(8443); setProto('tcp'); handleCheckPort(8443); }}
                className="px-2 py-0.5 text-[10px] rounded bg-slate-100 dark:bg-slate-800 hover:bg-purple-50 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
              >
                8443 ➔ 8443
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  انتخاب تانل واسط (Tunnel Carrier)
                </label>
                <select
                  value={tunnelId}
                  onChange={(e) => setTunnelId(Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500 font-mono"
                >
                  {tunnels.map((tun) => (
                    <option key={tun.id} value={tun.id}>
                      {tun.name} ({tun.role === 'iran' ? 'سرور ایران' : 'سرور خارج'} - {tun.method} - پورت تانل: {tun.port})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    پورت ورودی در سرور ایران (Public Port)
                  </label>
                  <input
                    type="number"
                    value={publicPort}
                    onChange={(e) => {
                      setPublicPort(Number(e.target.value));
                      if (portWarning) setPortWarning('');
                    }}
                    onBlur={() => handleCheckPort(publicPort)}
                    placeholder="مثال: 443"
                    className={`w-full bg-slate-50 dark:bg-[#131e36] border ${
                      portWarning ? 'border-amber-500' : 'border-slate-300 dark:border-slate-700/80'
                    } rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500`}
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    پورتی که کاربران در کلاینت وارد می‌کنند
                  </span>
                  {portWarning && (
                    <div className="mt-1 text-[11px] text-amber-500 flex items-center gap-1 font-sans">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{portWarning}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    پورت مقصد در سرور خارج (Dest Port)
                  </label>
                  <input
                    type="number"
                    value={destPort}
                    onChange={(e) => setDestPort(Number(e.target.value))}
                    placeholder="مثال: 443"
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    پورتی که پنل یا وب‌سرور روی خارج به آن گوش می‌دهد
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">پروتکل ارتباطی</label>
                  <select
                    value={proto}
                    onChange={(e) => setProto(e.target.value as Proto)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 outline-none uppercase font-mono focus:border-emerald-500"
                  >
                    <option value="tcp">TCP (پیش‌فرض VLESS, Trojan, وب)</option>
                    <option value="udp">UDP (بازی، DNS، ترافیک صوتی)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">حالت فوروارد</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as ForwardMode)}
                    className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                  >
                    <option value="preserve-ip">Preserve-IP (حفظ IP واقعی کاربران)</option>
                    <option value="snat">SNAT (فوروارد NAT استاندارد)</option>
                  </select>
                </div>
              </div>

              {/* Multi-Hop Relay Chaining */}
              <div className="p-3 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-2">
                <label className="text-xs font-semibold text-purple-700 dark:text-purple-300 block">
                  رله زنجیره‌ای چند مقصدی (Multi-Hop Relay - اختیاری)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <input
                      type="text"
                      placeholder="IP مقصد نهایی (مثلاً 10.88.2.2)"
                      value={targetAddr}
                      onChange={(e) => setTargetAddr(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-purple-500"
                    />
                  </div>
                  <div>
                    <input
                      type="number"
                      placeholder="پورت مقصد"
                      value={targetPort || ''}
                      onChange={(e) => setTargetPort(Number(e.target.value))}
                      className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-purple-500"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                  اگر این فیلد پر شود، سرور خارج این تانل به عنوان گره واسط (Relay) عمل کرده و ترافیک را به سرور بعدی هدایت می‌کند.
                </p>
              </div>
            </div>

            {/* Error Message */}
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Preview Section */}
            {preview && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36] border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <p className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{preview.description}</span>
                </p>
                <div className="space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {preview.changes.map((c, i) => (
                    <div key={i}>• {c}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                انصراف
              </button>

              <div className="flex items-center gap-2">
                {!preview ? (
                  <button
                    type="button"
                    onClick={handlePreview}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>پیش‌نمایش قوانین eBPF</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleApply}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold shadow-md shadow-emerald-900/30 flex items-center gap-1.5"
                  >
                    {submitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>اعمال و فعال‌سازی</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
