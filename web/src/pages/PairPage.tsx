import React, { useState, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { getCarrierMeta } from '../components/ui/VisualWidgets';
import {
  Link2,
  CheckCircle2,
  AlertCircle,
  ClipboardPaste,
  ShieldCheck,
  Terminal,
  RefreshCw,
  Sparkles
} from 'lucide-react';

interface PairPageProps {
  onSuccess: () => void;
}

function tryDecodeZbLink(raw: string): Record<string, any> | null {
  const clean = raw.trim();
  if (!clean.startsWith('zb://')) return null;
  try {
    const b64 = clean.slice(5).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const jsonStr = atob(b64 + pad);
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // ignore decode errors for signed/compressed variants
  }
  return null;
}

export const PairPage: React.FC<PairPageProps> = ({ onSuccess }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const isFA = lang === 'fa';

  const [link, setLink] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const decodedPreview = useMemo(() => tryDecodeZbLink(link), [link]);

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setLink(text.trim());
        setError('');
      }
    } catch {
      toast.warning(isFA ? 'دسترسی به کلیپ‌بورد مرورگر مجاز نیست' : 'Clipboard read permission denied');
    }
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;

    setLoading(true);
    setError('');
    try {
      const created = await api.pairTunnel(link.trim());
      toast.success(
        isFA ? 'تانل با موفقیت متصل و همگام‌سازی شد!' : 'Tunnel paired and activated!',
        created?.name ? `${created.name} (${created.method})` : undefined
      );
      onSuccess();
    } catch (err: any) {
      const msg = err.message || (isFA ? 'خطا در اتصال تانل' : 'Failed to pair tunnel');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const carrierMeta = getCarrierMeta(decodedPreview?.method || decodedPreview?.m);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Hero Header Card */}
      <div className="bento-card rounded-3xl p-6 sm:p-7 relative overflow-hidden">
        <div className="absolute -top-16 -left-16 w-56 h-56 bg-cyan-500/12 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-500 dark:text-cyan-400 shrink-0 shadow-glow-cyan">
            <Link2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">{t.pair}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {isFA
                ? 'پیوند رمزنگاری‌شده zb:// تولیدشده در سرور مقابل را وارد کنید تا کلید مشترک، ساب‌نت، پروتکل حامل و قوانین فوروارد به‌صورت خودکار پیکربندی شوند.'
                : 'Paste the zb:// pairing link generated on the peer server to automatically configure shared keys, carrier, subnet, and forwards.'}
            </p>
          </div>
        </div>
      </div>

      {/* Main Form Bento Card */}
      <div className="bento-card rounded-3xl p-6 sm:p-7 space-y-5">
        <form onSubmit={handlePair} className="space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs text-slate-700 dark:text-slate-200 font-bold">{t.pairingLink}</label>
              <button
                type="button"
                onClick={handlePasteClipboard}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 border border-slate-200 dark:border-slate-700 transition-colors"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>{isFA ? 'جایگذاری از کلیپ‌بورد' : 'Paste from Clipboard'}</span>
              </button>
            </div>
            <textarea
              rows={4}
              required
              dir="ltr"
              placeholder="zb://eyJ2IjoxLCJuYW1lIjoidDEiLCJtZXRob2QiOi..."
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                if (error) setError('');
              }}
              className="zb-input font-mono text-cyan-700 dark:text-cyan-300 leading-relaxed resize-none"
            />
          </div>

          {/* Live Decoded Link Inspector */}
          {decodedPreview && (
            <div className="p-4 rounded-2xl bg-emerald-500/8 border border-emerald-500/25 space-y-3 animate-slide-up-fade">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>{isFA ? 'پیش‌نمایش مشخصات استخراج‌شده از لینک' : 'Decoded Link Metadata'}</span>
                </span>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${carrierMeta.classes}`}>
                  {carrierMeta.label}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono" dir="ltr">
                {decodedPreview.name && (
                  <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block">NAME</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{decodedPreview.name}</span>
                  </div>
                )}
                {decodedPreview.port && (
                  <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block">PORT</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{decodedPreview.port}</span>
                  </div>
                )}
                {decodedPreview.subnet && (
                  <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block">SUBNET</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{decodedPreview.subnet}</span>
                  </div>
                )}
                {decodedPreview.role && (
                  <div className="p-2.5 rounded-xl bg-white/80 dark:bg-[#090f1d] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block">PEER ROLE</span>
                    <span className="font-bold text-cyan-600 dark:text-cyan-400 uppercase">{decodedPreview.role}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>{isFA ? 'تبادل کلید ۲۵۶ بیتی بدون نیاز به تنظیم دستی' : 'Zero-touch 256-bit key provisioning'}</span>
            </div>

            <button
              type="submit"
              disabled={loading || !link.trim()}
              className="zb-btn-cyan px-6"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{loading ? (isFA ? 'در حال برقراری اتصال...' : 'Pairing...') : isFA ? 'اتصال و راه‌اندازی تانل' : 'Pair & Activate'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* CLI Tip Box */}
      <div className="p-4 rounded-2xl bg-slate-100/80 dark:bg-[#0b1222]/80 border border-slate-200/80 dark:border-slate-800/80 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
        <Terminal className="w-4 h-4 text-cyan-500 shrink-0" />
        <span>
          {isFA ? (
            <>
              همچنین می‌توانید در ترمینال لینوکس سرور مقابل دستور{' '}
              <code className="font-mono text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800" dir="ltr">
                zeroban pair "zb://..."
              </code>{' '}
              را اجرا نمایید.
            </>
          ) : (
            <>
              You can also pair directly via Linux CLI using{' '}
              <code className="font-mono text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                zeroban pair "zb://..."
              </code>
            </>
          )}
        </span>
      </div>
    </div>
  );
};
