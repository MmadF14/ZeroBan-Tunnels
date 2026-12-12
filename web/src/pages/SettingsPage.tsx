import React, { useState, useEffect, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { SwitchToggle } from '../components/ui/VisualWidgets';
import {
  Settings,
  Lock,
  Languages,
  Send,
  Bell,
  Download,
  Upload,
  Archive,
  Server,
  Sun,
  Moon,
  ShieldCheck,
  Palette,
  Clock
} from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const { t, lang, setLang } = useLanguage();
  const { theme, setTheme } = useTheme();
  const toast = useToast();
  const isFA = lang === 'fa';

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

  // Session Alive TTL states
  const [sessionTTLHours, setSessionTTLHours] = useState('24');
  const [sessionSaving, setSessionSaving] = useState(false);

  // Backup states
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setTelegramEnabled(s.telegram_enabled === 'true' || s.telegram_enabled === '1');
        setTelegram2FAEnabled(s.telegram_2fa_enabled === 'true' || s.telegram_2fa_enabled === '1');
        setBotToken(s.telegram_bot_token || '');
        setChatId(s.telegram_chat_id || '');
        if (s.session_ttl_hours) {
          setSessionTTLHours(s.session_ttl_hours);
        }
      })
      .catch(console.error);
  }, []);

  const handleSaveSessionTTL = async (e: React.FormEvent) => {
    e.preventDefault();
    const hrs = parseInt(sessionTTLHours, 10);
    if (!hrs || hrs < 1 || hrs > 8760) {
      toast.error(isFA ? 'زمان نشست باید بین ۱ تا ۸۷۶۰ ساعت باشد' : 'Session TTL must be between 1 and 8760 hours');
      return;
    }
    setSessionSaving(true);
    try {
      await api.updateSetting('session_ttl_hours', String(hrs));
      toast.success(isFA ? `تایم Alive نشست روی ${hrs} ساعت تنظیم شد` : `Session alive time updated to ${hrs}h`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update session TTL');
    } finally {
      setSessionSaving(false);
    }
  };

  const passwordStrength = useMemo(() => {
    if (!newPassword) return 0;
    let score = 0;
    if (newPassword.length >= 8) score += 25;
    if (newPassword.length >= 12) score += 25;
    if (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)) score += 25;
    if (/[0-9]/.test(newPassword) || /[^A-Za-z0-9]/.test(newPassword)) score += 25;
    return score;
  }, [newPassword]);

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
      toast.success(isFA ? 'رمز عبور پنل تغییر یافت' : 'Password updated');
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
      setTgError(isFA ? 'جهت فعال‌سازی ورود دو مرحله‌ای، توکن ربات و شناسه چت تلگرام الزامی است.' : 'Bot Token and Chat ID are required to enable 2FA.');
      setTgLoading(false);
      return;
    }

    try {
      await api.updateSetting('telegram_enabled', telegramEnabled ? 'true' : 'false');
      await api.updateSetting('telegram_bot_token', botToken);
      await api.updateSetting('telegram_chat_id', chatId);
      await api.updateSetting('telegram_2fa_enabled', telegram2FAEnabled ? 'true' : 'false');
      setTgMessage('تنظیمات تلگرام با موفقیت ذخیره شد.');
      toast.success(isFA ? 'تنظیمات ربات تلگرام ذخیره شد' : 'Telegram settings saved');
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
      toast.success(t.testAlertSent);
    } catch (err: any) {
      setTgError(err.message || 'خطا در ارسال پیام تستی');
      toast.error(err.message || 'Failed to send test alert');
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
      toast.success(isFA ? 'نسخه پشتیبان دانلود شد' : 'Backup archive downloaded');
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
      toast.success(t.restoreSuccess);
    } catch (err: any) {
      setBackupError(err.message || 'خطا در بازیابی پشتیبان');
      toast.error(err.message || 'Restore failed');
    } finally {
      setRestoringBackup(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bento-card rounded-3xl p-6 flex items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
          <Settings className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">{t.settings}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isFA
              ? 'شخصی‌سازی پوسته و زبان، امنیت رمز عبور، اتصال ربات تلگرام و پشتیبان‌گیری رمزنگاری‌شده'
              : 'Customize theme & language, manage credentials, Telegram alerts/2FA, and encrypted backups'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Column 1 (7 cols): Security & Telegram */}
        <div className="lg:col-span-7 space-y-6">
          {/* Telegram Alerts & 2FA Card */}
          <div className="bento-card rounded-3xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-cyan-500" />
                  <span>{t.telegramAlerts}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {t.telegramDesc}
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveTelegram} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{t.enableTelegram}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isFA ? 'ارسال آنی گزارش قطعی، بن فایروال و سوئیچ Failover' : 'Real-time tunnel health & failover alerts'}
                  </div>
                </div>
                <SwitchToggle checked={telegramEnabled} onChange={setTelegramEnabled} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {t.telegramBotToken}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder="123456789:ABCdef..."
                    className="zb-input font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {t.telegramChatId}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={chatId}
                    onChange={(e) => setChatId(e.target.value)}
                    placeholder="123456789 or -100..."
                    className="zb-input font-mono"
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-cyan-500/[0.06] border border-cyan-500/25 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-cyan-500" />
                    <span>{t.telegram2FA}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t.telegram2FADesc}</p>
                </div>
                <SwitchToggle checked={telegram2FAEnabled} onChange={setTelegram2FAEnabled} color="cyan" />
              </div>

              {tgError && <p className="text-xs text-rose-500 bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">{tgError}</p>}
              {tgMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20">{tgMessage}</p>}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={handleTestAlert}
                  disabled={tgTesting || !botToken || !chatId}
                  className="zb-btn-secondary"
                >
                  <Send className="w-3.5 h-3.5 text-cyan-500" />
                  <span>{tgTesting ? 'در حال ارسال...' : t.sendTestAlert}</span>
                </button>

                <button type="submit" disabled={tgLoading} className="zb-btn-primary px-6">
                  <span>{tgLoading ? 'در حال ثبت...' : t.save}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Session Alive Time Card */}
          <div className="bento-card rounded-3xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-500" />
                  <span>{isFA ? 'زمان فعال ماندن نشست (Session Alive)' : 'Session Alive Lifetime (TTL)'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {isFA
                    ? 'تعیین مدت زمان معتبر ماندن نشست لاگین کاربر بدون نیاز به ورود مجدد (۱ تا ۸۷۶۰ ساعت)'
                    : 'Configure how long authenticated panel sessions remain alive before requiring re-login (1–8760 hours)'}
                </p>
              </div>
              <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/25 shrink-0" dir="ltr">
                {sessionTTLHours || '24'}h
              </span>
            </div>

            <form onSubmit={handleSaveSessionTTL} className="space-y-3.5">
              <div className="flex flex-wrap gap-2">
                {[
                  { label: isFA ? '۱ ساعت' : '1h', val: '1' },
                  { label: isFA ? '۶ ساعت' : '6h', val: '6' },
                  { label: isFA ? '۱۲ ساعت' : '12h', val: '12' },
                  { label: isFA ? '۲۴ ساعت (پیش‌فرض)' : '24h (Default)', val: '24' },
                  { label: isFA ? '۳ روز (72h)' : '3 Days', val: '72' },
                  { label: isFA ? '۷ روز (168h)' : '7 Days', val: '168' },
                  { label: isFA ? '۳۰ روز (720h)' : '30 Days', val: '720' },
                ].map((preset) => (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => setSessionTTLHours(preset.val)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      sessionTTLHours === preset.val
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-500 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-[#080e1c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-emerald-500/30'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex-1 min-w-[160px]">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                    {isFA ? 'مدت دلخواه (به ساعت)' : 'Custom Lifetime (Hours)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8760}
                    dir="ltr"
                    value={sessionTTLHours}
                    onChange={(e) => setSessionTTLHours(e.target.value)}
                    className="zb-input font-mono"
                  />
                </div>
                <button type="submit" disabled={sessionSaving} className="zb-btn-primary px-6 self-end py-2.5">
                  <span>{sessionSaving ? (isFA ? 'در حال ثبت...' : 'Saving...') : t.save}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Change Password Card */}
          <div className="bento-card rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-500" />
              <span>{t.changePassword}</span>
            </h3>

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  {t.currentPassword}
                </label>
                <input
                  type="password"
                  required
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="zb-input font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {t.newPassword}
                  </label>
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="zb-input font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {isFA ? 'تکرار رمز عبور جدید' : 'Confirm New Password'}
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="zb-input font-mono"
                  />
                </div>
              </div>

              {newPassword.length > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-semibold text-slate-500">
                    <span>{isFA ? 'قدرت رمز عبور' : 'Password Strength'}</span>
                    <span className="font-mono">{passwordStrength}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden" dir="ltr">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        passwordStrength >= 75
                          ? 'bg-emerald-500'
                          : passwordStrength >= 50
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                      style={{ width: `${passwordStrength}%` }}
                    />
                  </div>
                </div>
              )}

              {error && <p className="text-xs text-rose-500 bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">{error}</p>}
              {message && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20">{message}</p>}

              <div className="flex justify-end pt-2">
                <button type="submit" disabled={loading} className="zb-btn-primary px-6">
                  <span>{loading ? 'در حال ثبت...' : t.save}</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Column 2 (5 cols): Appearance, Language, Backup & System Info */}
        <div className="lg:col-span-5 space-y-6">
          {/* Theme & Appearance Visual Card */}
          <div className="bento-card rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Palette className="w-4 h-4 text-indigo-400" />
              <span>{isFA ? 'پوسته و ظاهر پنل' : 'Interface Theme'}</span>
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`p-3.5 rounded-2xl border text-right rtl:text-right ltr:text-left transition-all ${
                  theme === 'dark'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080e1c]'
                }`}
              >
                <div className="h-12 rounded-xl bg-[#050811] border border-slate-800 p-2 mb-2.5 flex flex-col justify-between">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span className="w-6 h-2 rounded bg-slate-800" />
                  </div>
                  <div className="w-full h-2 rounded bg-emerald-500/30" />
                </div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Moon className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{isFA ? 'تیره (Obsidian)' : 'Obsidian Dark'}</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`p-3.5 rounded-2xl border text-right rtl:text-right ltr:text-left transition-all ${
                  theme === 'light'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080e1c]'
                }`}
              >
                <div className="h-12 rounded-xl bg-slate-100 border border-slate-200 p-2 mb-2.5 flex flex-col justify-between">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="w-6 h-2 rounded bg-white" />
                  </div>
                  <div className="w-full h-2 rounded bg-emerald-500/30" />
                </div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                  <span>{isFA ? 'روشن (Frosted)' : 'Frosted Light'}</span>
                </div>
              </button>
            </div>

            {/* Language Switcher */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                <Languages className="w-4 h-4 text-cyan-500" />
                <span>{t.language}</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setLang('fa')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                    lang === 'fa'
                      ? 'border-emerald-500 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.persian} (RTL)
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                    lang === 'en'
                      ? 'border-emerald-500 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.english} (LTR)
                </button>
              </div>
            </div>
          </div>

          {/* Backup & Restore Vault */}
          <div className="bento-card rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Archive className="w-4 h-4 text-emerald-500" />
              <span>{t.backupRestore}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{t.backupDesc}</p>

            {backupError && <p className="text-xs text-rose-500 bg-rose-500/10 p-3 rounded-xl border border-rose-500/20">{backupError}</p>}
            {backupMessage && <p className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20">{backupMessage}</p>}

            <div className="grid grid-cols-1 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDownloadBackup}
                disabled={downloadingBackup}
                className="zb-btn-secondary py-3 justify-center"
              >
                <Download className="w-4 h-4 text-emerald-500" />
                <span>{downloadingBackup ? 'در حال آماده‌سازی...' : t.downloadBackup}</span>
              </button>

              <label className="zb-btn-secondary py-3 justify-center cursor-pointer">
                <Upload className="w-4 h-4 text-cyan-500" />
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

          {/* Engine Build Info Card */}
          <div className="bento-card rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-500">
                  <Server className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">ZeroBan Tunnels</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Anti-DPI Control Plane</div>
                </div>
              </div>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-xl border border-emerald-500/25 text-xs font-bold">
                v1.0.0
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs font-mono" dir="ltr">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200/70 dark:border-slate-800">
                <span className="text-[10px] text-slate-400 block">DATA PLANE</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">Go + Linux TUN</span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200/70 dark:border-slate-800">
                <span className="text-[10px] text-slate-400 block">STORAGE</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">SQLite WAL</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
