import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Settings, Lock, Languages, Check, ShieldCheck } from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const { t, lang, setLang } = useLanguage();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    try {
      await api.updatePassword(oldPassword, newPassword);
      setMessage('رمز عبور با موفقیت بروزرسانی شد.');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setError(err.message || 'خطا در تغییر رمز عبور');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <Settings className="w-5 h-5 text-emerald-400" />
          <span>{t.settings}</span>
        </h2>
        <p className="text-xs text-slate-400 mt-1">مدیریت رمز عبور، زبان و تنظیمات امنیتی پنل.</p>
      </div>

      {/* Language Selector Card */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
          <Languages className="w-4 h-4 text-cyan-400" />
          <span>{t.language}</span>
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setLang('fa')}
            className={`p-3 rounded-xl border text-center text-xs font-semibold transition-all ${
              lang === 'fa'
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                : 'border-dark-border bg-dark-surface text-slate-400 hover:text-white'
            }`}
          >
            {t.persian} (فارسی - پیش‌فرض)
          </button>
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`p-3 rounded-xl border text-center text-xs font-semibold transition-all ${
              lang === 'en'
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                : 'border-dark-border bg-dark-surface text-slate-400 hover:text-white'
            }`}
          >
            {t.english}
          </button>
        </div>
      </div>

      {/* Change Password Card */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
          <Lock className="w-4 h-4 text-emerald-400" />
          <span>{t.changePassword}</span>
        </h3>

        <form onSubmit={handleChangePassword} className="space-y-3">
          <div>
            <label className="text-xs text-slate-400 block mb-1">{t.currentPassword}</label>
            <input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs text-slate-100 outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">{t.newPassword}</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs text-slate-100 outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">تکرار رمز عبور جدید</label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full bg-dark-surface border border-dark-border rounded-xl px-3.5 py-2 text-xs text-slate-100 outline-none"
            />
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}
          {message && <p className="text-xs text-emerald-400">{message}</p>}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold text-xs"
            >
              {loading ? 'در حال ثبت...' : t.save}
            </button>
          </div>
        </form>
      </div>

      {/* About Box */}
      <div className="glass-panel p-6 rounded-2xl flex items-center justify-between text-xs text-slate-400">
        <div>
          <div className="font-bold text-slate-200">ZeroBan Tunnels Engine</div>
          <div className="text-[11px] mt-0.5">Clean-room reverse-engineered Native Go Tunneling</div>
        </div>
        <span className="font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
          v1.0.0
        </span>
      </div>
    </div>
  );
};
