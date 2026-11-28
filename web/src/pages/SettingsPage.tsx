import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Settings, Lock, Languages, Check, ShieldCheck, Send, Bell, Download, Upload, Archive, Info, Server } from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const { t, lang, setLang } = useLanguage();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Telegram states
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [telegram2FAEnabled, setTelegram2FAEnabled] = useState(false);
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [tgLoading, setTgLoading] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgMessage, setTgMessage] = useState('');
  const [tgError, setTgError] = useState('');

  // Backup states
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');

  useEffect(() => {
    api.getSettings().then((s) => {
      setTelegramEnabled(s.telegram_enabled === 'true' || s.telegram_enabled === '1');
      setTelegram2FAEnabled(s.telegram_2fa_enabled === 'true' || s.telegram_2fa_enabled === '1');
      setBotToken(s.telegram_bot_token || '');
      setChatId(s.telegram_chat_id || '');
    }).catch(console.error);
  }, []);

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

  const handleSaveTelegram = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgLoading(true);
    setTgError('');
    setTgMessage('');

    if (telegram2FAEnabled && (!botToken.trim() || !chatId.trim())) {
      setTgError(lang === 'fa' ? 'جهت فعال‌سازی ورود دو مرحله‌ای، توکن ربات و شناسه چت تلگرام الزامی است.' : 'Bot Token and Chat ID are required to enable 2FA.');
      setTgLoading(false);
      return;
    }

    try {
      await api.updateSetting('telegram_enabled', telegramEnabled ? 'true' : 'false');
      await api.updateSetting('telegram_bot_token', botToken);
      await api.updateSetting('telegram_chat_id', chatId);
      await api.updateSetting('telegram_2fa_enabled', telegram2FAEnabled ? 'true' : 'false');
      setTgMessage('تنظیمات تلگرام با موفقیت ذخیره شد.');
    } catch (err: any) {
      setTgError(err.message || 'خطا در ذخیره تنظیمات تلگرام');
    } finally {
      setTgLoading(false);
    }
  };

  const handleTestAlert = async () => {
    setTgTesting(true);
    setTgError('');
    setTgMessage('');
    try {
      await api.sendTestAlert();
      setTgMessage(t.testAlertSent);
    } catch (err: any) {
      setTgError(err.message || 'خطا در ارسال پیام تستی');
    } finally {
      setTgTesting(false);
    }
  };

  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    setBackupError('');
    setBackupMessage('');
    try {
      const blob = await api.downloadBackup();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zeroban-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      setBackupMessage('فایل پشتیبان با موفقیت دانلود شد.');
    } catch (err: any) {
      setBackupError(err.message || 'خطا در دانلود فایل پشتیبان');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!window.confirm('بازیابی پشتیبان پایگاه داده و گواهی‌ها را بازنویسی می‌کند. آیا ادامه می‌دهید؟')) {
      e.target.value = '';
      return;
    }

    setRestoringBackup(true);
    setBackupError('');
    setBackupMessage('');
    try {
      await api.restoreBackup(file);
      setBackupMessage(t.restoreSuccess);
    } catch (err: any) {
      setBackupError(err.message || 'خطا در بازیابی پشتیبان');
    } finally {
      setRestoringBackup(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
            <Settings className="w-5 h-5" />
          </div>
          <span>{t.settings}</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">مدیریت رمز عبور، زبان سامانه، پشتیبان‌گیری و اعلانات امنیتی پنل.</p>
      </div>

      {/* Two Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Right Column: Change Password & Telegram */}
        <div className="space-y-6">
          {/* Change Password Card */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-lg">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              <span>{t.changePassword}</span>
            </h3>

            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-400 block mb-1.5">{t.currentPassword}</label>
                <input
                  type="password"
                  required
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-400 block mb-1.5">{t.newPassword}</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-400 block mb-1.5">تکرار رمز عبور جدید</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {error && <p className="text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20">{error}</p>}
              {message && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-2.5 rounded-lg border border-emerald-500/20">{message}</p>}

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs shadow-md shadow-emerald-900/30 transition-all"
                >
                  {loading ? 'در حال ثبت...' : t.save}
                </button>
              </div>
            </form>
          </div>

          {/* Telegram Alerts Card */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-lg">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bell className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
              <span>{t.telegramAlerts}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.telegramDesc}
            </p>

            <form onSubmit={handleSaveTelegram} className="space-y-4 pt-1">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  id="tg_enabled"
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500 bg-slate-100 dark:bg-[#131e36] border-slate-300 dark:border-slate-700 focus:ring-0"
                />
                <label htmlFor="tg_enabled" className="text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  {t.enableTelegram}
                </label>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-400 block mb-1.5">{t.telegramBotToken}</label>
                <input
                  type="text"
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456789:ABCdef..."
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-400 block mb-1.5">{t.telegramChatId}</label>
                <input
                  type="text"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="123456789 or -100..."
                  className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    id="tg_2fa_enabled"
                    checked={telegram2FAEnabled}
                    onChange={(e) => setTelegram2FAEnabled(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded text-cyan-500 bg-slate-100 dark:bg-[#131e36] border-slate-300 dark:border-slate-700 focus:ring-0"
                  />
                  <div>
                    <label htmlFor="tg_2fa_enabled" className="text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer block">
                      {t.telegram2FA}
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {t.telegram2FADesc}
                    </p>
                  </div>
                </div>
              </div>

              {tgError && <p className="text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20">{tgError}</p>}
              {tgMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-2.5 rounded-lg border border-emerald-500/20">{tgMessage}</p>}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleTestAlert}
                  disabled={tgTesting || !botToken || !chatId}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center gap-1.5 transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{tgTesting ? 'در حال ارسال تست...' : t.sendTestAlert}</span>
                </button>

                <button
                  type="submit"
                  disabled={tgLoading}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs shadow-md shadow-emerald-900/30 transition-all"
                >
                  {tgLoading ? 'در حال ثبت...' : t.save}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Left Column: Language, Backup & Restore, System Info */}
        <div className="space-y-6">
          {/* Language Selector Card */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-lg">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Languages className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
              <span>{t.language}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">زبان رابط کاربری سامانه را انتخاب نمایید:</p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setLang('fa')}
                className={`p-3.5 rounded-xl border text-center text-xs font-semibold transition-all ${
                  lang === 'fa'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.persian} (فارسی - پیش‌فرض)
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`p-3.5 rounded-xl border text-center text-xs font-semibold transition-all ${
                  lang === 'en'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.english}
              </button>
            </div>
          </div>

          {/* Backup & Restore Card */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-4 shadow-sm dark:shadow-lg">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Archive className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              <span>{t.backupRestore}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.backupDesc}
            </p>

            {backupError && <p className="text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20">{backupError}</p>}
            {backupMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-2.5 rounded-lg border border-emerald-500/20">{backupMessage}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownloadBackup}
                disabled={downloadingBackup}
                className="p-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-sm"
              >
                <Download className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                <span>{downloadingBackup ? 'در حال آماده‌سازی...' : t.downloadBackup}</span>
              </button>

              <label className="p-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 border border-slate-300 dark:border-slate-700 cursor-pointer text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-sm">
                <Upload className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
                <span>{restoringBackup ? t.restoring : t.restoreBackup}</span>
                <input
                  type="file"
                  accept=".tar.gz,application/gzip"
                  disabled={restoringBackup}
                  onChange={handleRestoreBackup}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* About & System Info Box */}
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-6 rounded-2xl space-y-3 shadow-sm dark:shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
                  <Server className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-sm text-slate-800 dark:text-slate-200">ZeroBan Tunnels Panel</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">سیستم تانلینگ پیشرفته و دوطرفه ضد فیلتر</div>
                </div>
              </div>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 text-xs font-bold">
                v1.0.0
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <div>
                <span>موتور ارتباطی:</span>
                <span className="text-slate-800 dark:text-slate-200 font-semibold mr-1.5">Native Go + TUN</span>
              </div>
              <div>
                <span>پایگاه داده:</span>
                <span className="text-slate-800 dark:text-slate-200 font-semibold mr-1.5">SQLite WAL</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
