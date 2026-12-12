import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../api/client';
import {
  ShieldCheck,
  Lock,
  User,
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  CheckCircle2,
  Sun,
  Moon,
  Languages,
  Cpu,
  Zap,
  Radio
} from 'lucide-react';

interface LoginPageProps {
  onLoginSuccess: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const { t, lang, toggleLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const isRTL = lang === 'fa';
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // 2FA state
  const [is2FA, setIs2FA] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [twoFACode, setTwoFACode] = useState('');
  const [resending, setResending] = useState(false);
  const [resendSuccess, setResendSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    setLoading(true);
    setError('');
    setResendSuccess(false);
    try {
      const res = await api.login(password, username);
      if (res.requires_2fa && res.challenge_id) {
        setIs2FA(true);
        setChallengeId(res.challenge_id);
        setTwoFACode('');
        return;
      }
      onLoginSuccess();
    } catch (err: any) {
      setError(err.message || (isRTL ? 'نام کاربری یا رمز عبور اشتباه است.' : 'Invalid username or password.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFACode || twoFACode.length < 6) return;

    setLoading(true);
    setError('');
    try {
      await api.verify2FA(challengeId, twoFACode);
      onLoginSuccess();
    } catch (err: any) {
      setError(err.message || (isRTL ? 'کد تأیید نامعتبر یا منقضی شده است.' : 'Invalid or expired verification code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend2FA = async () => {
    if (!challengeId || resending) return;
    setResending(true);
    setError('');
    setResendSuccess(false);
    try {
      await api.resend2FA(challengeId);
      setResendSuccess(true);
      setTimeout(() => setResendSuccess(false), 4000);
    } catch (err: any) {
      setError(err.message || (isRTL ? 'خطا در ارسال مجدد کد' : 'Failed to resend code'));
    } finally {
      setResending(false);
    }
  };

  const handleBackToLogin = () => {
    setIs2FA(false);
    setChallengeId('');
    setTwoFACode('');
    setError('');
  };

  return (
    <div className="min-h-screen bg-dark-bg zb-grid-bg flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
      {/* Ambient Aurora Orbs */}
      <div className="absolute -top-24 right-1/4 w-[480px] h-[480px] bg-emerald-500/12 rounded-full blur-[120px] pointer-events-none animate-float-slow" />
      <div className="absolute -bottom-24 left-1/4 w-[480px] h-[480px] bg-cyan-500/12 rounded-full blur-[120px] pointer-events-none animate-float-slow" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[640px] h-[240px] bg-indigo-500/8 rounded-full blur-[110px] pointer-events-none" />

      {/* Top Quick Utility Bar */}
      <div className="relative z-10 flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 p-[1px] shadow-glow-emerald">
            <div className="w-full h-full rounded-[11px] bg-slate-950 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
          </div>
          <span className="font-extrabold text-sm text-slate-800 dark:text-slate-100 tracking-tight">
            ZeroBan <span className="text-emerald-500 font-mono text-xs">OS</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            className="px-3 py-1.5 rounded-xl bento-card text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 hover:border-emerald-500/40"
          >
            <Languages className="w-3.5 h-3.5 text-cyan-500" />
            <span className="uppercase font-mono">{lang}</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-xl bento-card text-slate-700 dark:text-slate-300 hover:border-emerald-500/40"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
          </button>
        </div>
      </div>

      {/* Main Centered Vault Card */}
      <div className="relative z-10 my-auto py-8 flex items-center justify-center">
        <div className="w-full max-w-[430px] bento-card rounded-[28px] overflow-hidden shadow-2xl animate-slide-up-fade">
          {/* Top Accent Beam */}
          <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500" />

          <div className="p-7 sm:p-9 space-y-6">
            {/* Emblem & Title */}
            <div className="text-center space-y-2.5">
              <div className="relative w-16 h-16 mx-auto">
                <div className="absolute inset-0 rounded-2xl bg-emerald-500/25 blur-xl animate-pulse" />
                <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-500 p-[1.5px] shadow-glow-emerald">
                  <div className="w-full h-full rounded-[14px] bg-white dark:bg-[#090f1f] flex items-center justify-center">
                    {is2FA ? (
                      <KeyRound className="w-8 h-8 text-cyan-500 dark:text-cyan-400" />
                    ) : (
                      <ShieldCheck className="w-8 h-8 text-emerald-500 dark:text-emerald-400" />
                    )}
                  </div>
                </div>
              </div>

              <div>
                <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  {is2FA ? t.enter2FACode : t.appName}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  {is2FA ? t.enter2FACodeDesc : t.appSubtitle}
                </p>
              </div>
            </div>

            {is2FA ? (
              <form onSubmit={handleVerify2FA} className="space-y-4">
                <div>
                  <label className="text-xs text-slate-600 dark:text-slate-300 block mb-2 text-center font-semibold">
                    {t.twoFACode}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    dir="ltr"
                    maxLength={6}
                    pattern="[0-9]*"
                    inputMode="numeric"
                    placeholder="• • • • • •"
                    value={twoFACode}
                    onChange={(e) => setTwoFACode(e.target.value.replace(/[^0-9]/g, ''))}
                    className="zb-input py-3.5 text-center text-2xl font-mono tracking-[0.5em] font-extrabold"
                  />
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {resendSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t.codeResent}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || twoFACode.length < 6}
                  className="zb-btn-primary w-full py-3 text-xs"
                >
                  {loading ? (isRTL ? 'در حال اعتبارسنجی...' : 'Verifying...') : t.verifyAndLogin}
                </button>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={handleBackToLogin}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 flex items-center gap-1.5 transition-colors font-medium"
                  >
                    {isRTL ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                    <span>{t.backToLogin}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResend2FA}
                    disabled={resending}
                    className="text-cyan-600 dark:text-cyan-400 hover:underline disabled:opacity-50 flex items-center gap-1 font-semibold"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                    <span>{resending ? (isRTL ? 'ارسال...' : 'Sending...') : t.resendCode}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {t.username}
                  </label>
                  <div className="relative" dir="ltr">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      required
                      dir="ltr"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="zb-input py-3 pl-11 pr-4 font-mono text-left"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                    {t.password}
                  </label>
                  <div className="relative" dir="ltr">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      dir="ltr"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="zb-input py-3 pl-11 pr-11 font-mono text-left"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="zb-btn-primary w-full py-3 text-xs mt-1"
                >
                  {loading ? (isRTL ? 'در حال احراز هویت...' : 'Authenticating...') : t.login}
                </button>
              </form>
            )}

            {/* Security Capability Footer Pills */}
            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-center gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                <Zap className="w-3 h-3 text-emerald-500" />
                ChaCha20-Poly1305
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                <Radio className="w-3 h-3 text-cyan-500" />
                TLS 1.3 Reality
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/70">
                <Cpu className="w-3 h-3 text-indigo-400" />
                Kernel TUN
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Copyright / System Stamp */}
      <div className="relative z-10 text-center text-[11px] font-mono text-slate-400 dark:text-slate-600">
        ZeroBan Anti-DPI Tunneling Engine • End-to-End Encrypted Control Plane
      </div>
    </div>
  );
};
