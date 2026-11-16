import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { ShieldCheck, Lock, User, AlertCircle, Eye, EyeOff, KeyRound, ArrowRight, ArrowLeft, RotateCcw, CheckCircle2 } from 'lucide-react';

interface LoginPageProps {
  onLoginSuccess: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const { t, lang } = useLanguage();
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
    <div className="min-h-screen bg-dark-bg flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background glow effects */}
      <div className="absolute top-1/3 left-1/3 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute bottom-1/3 right-1/3 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-md glass-panel p-8 rounded-3xl border border-dark-border shadow-2xl relative z-10 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-500 to-cyan-500 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
            {is2FA ? (
              <KeyRound className="w-8 h-8 text-white" />
            ) : (
              <ShieldCheck className="w-8 h-8 text-white" />
            )}
          </div>
          <h1 className="text-xl font-extrabold tracking-wide bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
            {is2FA ? t.enter2FACode : t.appName}
          </h1>
          <p className="text-xs text-dark-muted font-medium">
            {is2FA ? t.enter2FACodeDesc : t.appSubtitle}
          </p>
        </div>

        {/* 2FA Form */}
        {is2FA ? (
          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div>
              <label className="text-xs text-slate-300 block mb-1.5 text-center font-medium">
                {t.twoFACode}
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={6}
                  pattern="[0-9]*"
                  inputMode="numeric"
                  placeholder="000000"
                  value={twoFACode}
                  onChange={(e) => setTwoFACode(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl py-3 px-4 text-center text-xl font-mono tracking-widest text-slate-100 font-bold focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {resendSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>{t.codeResent}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || twoFACode.length < 6}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-600 hover:to-cyan-600 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-emerald-500/20 transition-all duration-200"
            >
              {loading ? (isRTL ? 'در حال بررسی...' : 'Verifying...') : t.verifyAndLogin}
            </button>

            <div className="flex items-center justify-between pt-2 border-t border-dark-border/40 text-xs">
              <button
                type="button"
                onClick={handleBackToLogin}
                className="text-slate-400 hover:text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                {isRTL ? <ArrowRight className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
                <span>{t.backToLogin}</span>
              </button>

              <button
                type="button"
                onClick={handleResend2FA}
                disabled={resending}
                className="text-cyan-400 hover:text-cyan-300 disabled:opacity-50 flex items-center gap-1 transition-colors"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                <span>{resending ? (isRTL ? 'ارسال...' : 'Sending...') : t.resendCode}</span>
              </button>
            </div>
          </form>
        ) : (
          /* Standard Login Form */
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-xs text-slate-300 block mb-1.5">{t.username}</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute right-3.5 top-3 rtl:right-3.5 rtl:left-auto ltr:left-3.5 ltr:right-auto" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl py-2.5 px-10 text-xs text-slate-100 font-medium focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-slate-300 block mb-1.5">{t.password}</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3 rtl:right-3.5 rtl:left-auto ltr:left-3.5 ltr:right-auto" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-dark-surface border border-dark-border rounded-xl py-2.5 px-10 text-xs text-slate-100 font-medium focus:outline-none focus:border-emerald-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-3.5 top-3 rtl:left-3.5 rtl:right-auto ltr:right-3.5 ltr:left-auto text-slate-400 hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-600 hover:to-cyan-600 text-white font-bold text-xs shadow-lg shadow-emerald-500/20 transition-all duration-200"
            >
              {loading ? (isRTL ? 'در حال بررسی...' : 'Checking...') : t.login}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
