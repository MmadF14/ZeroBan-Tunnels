import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Link2, CheckCircle2, AlertCircle } from 'lucide-react';

interface PairPageProps {
  onSuccess: () => void;
}

export const PairPage: React.FC<PairPageProps> = ({ onSuccess }) => {
  const { t } = useLanguage();
  const [link, setLink] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;

    setLoading(true);
    setError('');
    try {
      await api.pairTunnel(link.trim());
      alert('تانل با موفقیت متصل و راه‌اندازی شد!');
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'خطا در اتصال تانل');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Link2 className="w-5 h-5 text-cyan-500 dark:text-cyan-400" />
          <span>{t.pair}</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          لینک اختصاصی zb:// تولید شده توسط سرور مقابل را در کادر زیر وارد کنید تا تانل به‌صورت خودکار متصل شود.
        </p>
      </div>

      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl shadow-sm dark:shadow-xl">
        <form onSubmit={handlePair} className="space-y-4">
          <div>
            <label className="text-xs text-slate-700 dark:text-slate-300 font-semibold block mb-2">{t.pairingLink}</label>
            <textarea
              rows={4}
              required
              placeholder="zb://eyJ2IjoxLCJuYW1lIjoidDEiLCJtZXRob2QiOi..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl p-3.5 text-xs text-cyan-700 dark:text-cyan-300 font-mono focus:outline-none focus:border-cyan-500 placeholder:text-slate-400 dark:placeholder:text-slate-600"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={loading || !link.trim()}
              className="px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold text-xs transition-colors flex items-center gap-2 shadow-md shadow-cyan-900/30"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{loading ? 'در حال برقراری اتصال...' : 'اتصال و راه‌اندازی تانل'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
