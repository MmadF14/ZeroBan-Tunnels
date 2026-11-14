import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Role, Method, PreviewResponse } from '../types';
import { Server, Radio, ArrowLeft, ArrowRight, CheckCircle2, Shield, Eye, Send } from 'lucide-react';

interface NewTunnelWizardProps {
  onComplete: () => void;
  onCancel: () => void;
}

export const NewTunnelWizard: React.FC<NewTunnelWizardProps> = ({ onComplete, onCancel }) => {
  const { t } = useLanguage();
  const [step, setStep] = useState(1);
  const [role, setRole] = useState<Role>('iran');
  const [method, setMethod] = useState<Method>('udp-aead');
  const [name, setName] = useState('');
  const [iranAddr, setIranAddr] = useState('');
  const [port, setPort] = useState(55443);
  const [subnet, setSubnet] = useState('10.88.1.0/30');
  const [mtu, setMtu] = useState(1420);

  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [createdLink, setCreatedLink] = useState('');

  const handlePreview = async () => {
    setLoading(true);
    try {
      const res = await api.preview('create_tunnel', {
        tunnel: {
          name,
          role,
          method,
          iran_addr: iranAddr || '127.0.0.1',
          port: Number(port),
          subnet,
          mtu: Number(mtu),
          secret: 'auto_generated_32_bytes_secret',
          enabled: true,
        },
      });
      setPreviewData(res);
      setStep(4);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    setLoading(true);
    try {
      const tun = await api.createTunnel({
        name,
        role,
        method,
        iran_addr: iranAddr || '127.0.0.1',
        port: Number(port),
        subnet,
        mtu: Number(mtu),
        secret: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
        enabled: true,
      });

      // Get pairing link
      try {
        const linkRes = await api.getPairLink(tun.id);
        setCreatedLink(linkRes.link);
      } catch {
        // ignore if not iran
      }

      setStep(5);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-100">{t.newTunnel}</h2>
          <p className="text-xs text-slate-400 mt-1">مرحله {step} از 5</p>
        </div>
        <button
          onClick={onCancel}
          className="text-xs text-slate-400 hover:text-white px-3 py-1.5 rounded-xl border border-dark-border"
        >
          {t.cancel}
        </button>
      </div>

      <div className="glass-panel p-6 rounded-2xl">
        {/* Step 1: Role Selection */}
        {step === 1 && (
          <div className="space-y-6">
            <h3 className="text-base font-semibold text-slate-200">۱. نقش این سرور را انتخاب کنید</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setRole('iran')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  role === 'iran'
                    ? 'border-emerald-500 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-slate-100">{t.iranNode}</span>
                  <Server className={`w-5 h-5 ${role === 'iran' ? 'text-emerald-400' : 'text-slate-400'}`} />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  سروری که در داخل ایران قرار دارد، ترافیک ورودی کاربران را دریافت و فوروارد می‌کند.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRole('kharej')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  role === 'kharej'
                    ? 'border-cyan-500 bg-cyan-500/10 shadow-lg shadow-cyan-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-bold text-slate-100">{t.kharejNode}</span>
                  <Server className={`w-5 h-5 ${role === 'kharej' ? 'text-cyan-400' : 'text-slate-400'}`} />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  سروری که در خارج قرار دارد، خروجی به اینترنت آزاد و فیلترشکن‌ها را فراهم می‌کند.
                </p>
              </button>
            </div>

            <div className="flex justify-end pt-4">
              <button
                onClick={() => setStep(2)}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs transition-colors flex items-center gap-2"
              >
                <span>مرحله بعد</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Method Selection */}
        {step === 2 && (
          <div className="space-y-6">
            <h3 className="text-base font-semibold text-slate-200">۲. حامل رمزگذاری تانل (Carrier) را انتخاب کنید</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setMethod('udp-aead')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  method === 'udp-aead'
                    ? 'border-emerald-500 bg-emerald-500/10 shadow-lg shadow-emerald-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-100">UDP-AEAD (توصیه شده)</span>
                  <Radio className="w-5 h-5 text-emerald-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  سرعت بسیار بالا با فریمینگ ضد تشخیص QUIC یا Plain، پدینگ تصادفی و رمزگذاری مدرن ChaCha20/AES.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMethod('tls-rev')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  method === 'tls-rev'
                    ? 'border-cyan-500 bg-cyan-500/10 shadow-lg shadow-cyan-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-100">TLS-Rev (معکوس)</span>
                  <Shield className="w-5 h-5 text-cyan-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  تانل معکوس با فینگرپرینت واقعی کروم (uTLS)، پاسخ فریبکارانه 404 به پروب‌های فیلترینگ.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMethod('ws-cdn')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  method === 'ws-cdn'
                    ? 'border-purple-500 bg-purple-500/10 shadow-lg shadow-purple-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-100">WebSocket + CDN</span>
                  <Radio className="w-5 h-5 text-purple-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  عبور ترافیک از CDN (مانند Cloudflare یا ابرآروان) و Reverse Proxy با پروتکل WebSocket و رمزنگاری AEAD.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMethod('ss-aead')}
                className={`p-5 rounded-2xl border text-right transition-all ${
                  method === 'ss-aead'
                    ? 'border-amber-500 bg-amber-500/10 shadow-lg shadow-amber-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-100">Shadowsocks-AEAD (ضد DPI)</span>
                  <Shield className="w-5 h-5 text-amber-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  استریم TCP با آنتروپی ۱۰۰٪ تصادفی بدون هیچ هدر و فینگرپرینت قابل شناسایی، مقاوم در برابر Active Probing و فیلترینگ عمیق.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMethod('rathole')}
                className={`p-5 rounded-2xl border text-right transition-all sm:col-span-2 ${
                  method === 'rathole'
                    ? 'border-rose-500 bg-rose-500/10 shadow-lg shadow-rose-500/10'
                    : 'border-dark-border bg-dark-surface/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-100">Rathole-Mux (استخر کانکشن‌های مالتی‌پلکس سریع)</span>
                  <Radio className="w-5 h-5 text-rose-400" />
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  استخر کانکشن‌های موازی پیش‌گرم (Pre-warmed) با پایش هارت‌بیت زیرثانیه‌ای. مقاومت ۱۰۰٪ در برابر بستن تصادفی کانکشن‌ها توسط فایروال بدون قطع شدن تانل.
                </p>
              </button>
            </div>

            <div className="flex justify-between pt-4">
              <button
                onClick={() => setStep(1)}
                className="px-4 py-2 rounded-xl border border-dark-border text-xs text-slate-300 hover:text-white"
              >
                قبلی
              </button>
              <button
                onClick={() => setStep(3)}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs transition-colors flex items-center gap-2"
              >
                <span>مرحله بعد</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Parameters */}
        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-base font-semibold text-slate-200">۳. مشخصات و پارامترهای شبکه تانل</h3>

            <div>
              <label className="text-xs text-slate-400 block mb-1">{t.tunnelName}</label>
              <input
                type="text"
                placeholder="مثلا t1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            {role === 'kharej' && (
              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.iranAddress}</label>
                <input
                  type="text"
                  placeholder="آدرس IP یا دامنه سرور ایران"
                  value={iranAddr}
                  onChange={(e) => setIranAddr(e.target.value)}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.port}</label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.subnet}</label>
                <input
                  type="text"
                  value={subnet}
                  onChange={(e) => setSubnet(e.target.value)}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">{t.mtu}</label>
                <input
                  type="number"
                  value={mtu}
                  onChange={(e) => setMtu(Number(e.target.value))}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
            </div>

            <div className="flex justify-between pt-6">
              <button
                onClick={() => setStep(2)}
                className="px-4 py-2 rounded-xl border border-dark-border text-xs text-slate-300 hover:text-white"
              >
                قبلی
              </button>
              <button
                disabled={!name}
                onClick={handlePreview}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold text-xs transition-colors flex items-center gap-2"
              >
                <Eye className="w-4 h-4" />
                <span>پیش‌نمایش تغییرات</span>
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Preview */}
        {step === 4 && previewData && (
          <div className="space-y-4">
            <h3 className="text-base font-semibold text-slate-200">۴. پیش‌نمایش تغییرات سیستمی (Preview)</h3>
            <p className="text-xs text-slate-400">{previewData.description}</p>

            <div className="p-4 rounded-xl bg-dark-surface border border-dark-border space-y-2 text-xs font-mono">
              {previewData.changes.map((change, i) => (
                <div key={i} className="flex items-center gap-2 text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{change}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-between pt-4">
              <button
                onClick={() => setStep(3)}
                className="px-4 py-2 rounded-xl border border-dark-border text-xs text-slate-300 hover:text-white"
              >
                ویرایش مشخصات
              </button>
              <button
                disabled={loading}
                onClick={handleApply}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs transition-colors flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>اعمال و ساخت تانل</span>
              </button>
            </div>
          </div>
        )}

        {/* Step 5: Success & Pairing Link */}
        {step === 5 && (
          <div className="space-y-6 text-center py-6">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-slate-100">تانل {name} با موفقیت ساخته شد!</h3>

            {createdLink && (
              <div className="p-4 rounded-2xl bg-dark-surface border border-dark-border text-right space-y-2">
                <p className="text-xs text-slate-400">
                  لینک اتصال (Pairing Link) اختصاصی برای سرور مقابل:
                </p>
                <textarea
                  readOnly
                  rows={3}
                  value={createdLink}
                  className="w-full bg-dark-bg p-3 rounded-xl border border-dark-border text-xs font-mono text-cyan-300 outline-none select-all"
                />
              </div>
            )}

            <button
              onClick={onComplete}
              className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs"
            >
              مشاهده در داشبورد
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
