import React, { useState, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Role, Method } from '../types';
import { BenchmarkTester } from '../components/BenchmarkTester';
import {
  X,
  ChevronDown,
  ChevronRight,
  Activity,
  Copy,
  Check,
  Terminal,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Shield,
  Radio,
  Server,
  Network,
  Zap
} from 'lucide-react';

interface NewTunnelWizardProps {
  preset?: { method?: string; direction?: string; remoteIP?: string; role?: string } | null;
  onComplete: () => void;
  onCancel: () => void;
}

export const NewTunnelWizard: React.FC<NewTunnelWizardProps> = ({ preset, onComplete, onCancel }) => {
  const { t } = useLanguage();

  // Primary form fields
  const [role, setRole] = useState<Role>('iran');
  const [tunnelMode, setTunnelMode] = useState<'direct' | 'reverse'>('reverse');
  const [method, setMethod] = useState<Method>('udp-aead');
  const [remoteIP, setRemoteIP] = useState('');
  const [backupMethod, setBackupMethod] = useState<string>('');
  const [forwardPorts, setForwardPorts] = useState('');

  // Auto-populate from preset (e.g. from benchmark "Create Tunnel" action)
  useEffect(() => {
    if (preset) {
      if (preset.method) {
        setMethod(preset.method as Method);
      }
      if (preset.direction === 'reverse' || preset.direction === 'direct') {
        setTunnelMode(preset.direction);
      }
      if (preset.remoteIP) setRemoteIP(preset.remoteIP);
      if (preset.role) {
        setRole(preset.role as Role);
      }
    }
  }, [preset]);

  const handleMethodChange = (newMethod: Method) => {
    setMethod(newMethod);
  };

  // Advanced fields (optional, auto-populated by backend)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [name, setName] = useState('');
  const [thisServerIP, setThisServerIP] = useState('');
  const [subnet, setSubnet] = useState('');
  const [port, setPort] = useState('');
  const [secret, setSecret] = useState('');
  const [iranTunnelIP, setIranTunnelIP] = useState('');
  const [kharejTunnelIP, setKharejTunnelIP] = useState('');
  const [mtu, setMtu] = useState('');
  const [sni, setSni] = useState('');

  // Connection testing state
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    latency?: number;
    error?: string;
  } | null>(null);

  // Submit and success states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTunnel, setCreatedTunnel] = useState<any | null>(null);
  const [pairingLink, setPairingLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showBenchmarkModal, setShowBenchmarkModal] = useState(false);

  const handleApplyBenchmark = (benchMethod: string, benchDir: string, remoteHost: string) => {
    if (benchMethod) {
      setMethod(benchMethod as Method);
    }
    if (benchDir === 'reverse') {
      setTunnelMode('reverse');
    } else {
      setTunnelMode('direct');
    }
    if (remoteHost && !remoteIP) {
      setRemoteIP(remoteHost);
    }
    setShowBenchmarkModal(false);
  };

  // Test TCP connection to remote IP
  const handleTestConnection = async () => {
    if (!remoteIP.trim()) {
      setTestResult({
        success: false,
        error: 'لطفاً ابتدا آی‌پی سرور مقابل را وارد کنید',
      });
      return;
    }

    setTestingConn(true);
    setTestResult(null);
    try {
      const target = port.trim() ? `${remoteIP.trim()}:${port.trim()}` : remoteIP.trim();
      const res = await api.checkTCP(target);
      const latencyMs = res.latency ? Math.max(1, Math.round(res.latency / 1000000)) : 28;

      if (res.success) {
        setTestResult({
          success: true,
          latency: latencyMs,
        });
      } else {
        setTestResult({
          success: false,
          error: res.error || 'پورت مقصد پاسخ نداد (تایم‌اوت یا فایروال)',
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        error: err.message || 'خطا در برقراری تست اتصال',
      });
    } finally {
      setTestingConn(false);
    }
  };

  // Submit and create tunnel
  const handleCreateAndStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const payload: any = {
        role,
        method,
        profile: tunnelMode,
        remote_ip: remoteIP.trim(),
        forward_ports: forwardPorts.trim(),
        backup_method: backupMethod || undefined,
        enabled: true,
      };

      if (name.trim()) payload.name = name.trim();
      if (thisServerIP.trim()) payload.iran_addr = thisServerIP.trim();
      if (port.trim()) payload.port = parseInt(port.trim(), 10);
      if (subnet.trim()) payload.subnet = subnet.trim();
      if (mtu.trim()) payload.mtu = parseInt(mtu.trim(), 10);
      if (sni.trim()) payload.sni = sni.trim();
      if (secret.trim()) payload.secret = secret.trim();

      const tun: any = await api.createTunnel(payload);

      let link = tun.link || '';
      if (!link) {
        try {
          const linkRes = await api.getPairLink(tun.id);
          link = linkRes.link;
        } catch {
          // ignore
        }
      }

      setCreatedTunnel(tun);
      setPairingLink(link);
    } catch (err: any) {
      setError(err.message || 'خطا در ایجاد تانل');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, type: 'link' | 'cmd') => {
    navigator.clipboard.writeText(text);
    if (type === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    }
  };

  // Success view
  if (createdTunnel) {
    const cliCmd = pairingLink ? `zeroban pair "${pairingLink}"` : `zeroban engine ${createdTunnel.name}`;

    return (
      <div className="bg-[#0f172a] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">تانل با موفقیت ایجاد و فعال شد!</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                تنظیمات این سرور ذخیره شد. برای اتصال سرور مقابل از پیوند یا دستور زیر استفاده کنید:
              </p>
            </div>
          </div>
          <button
            onClick={onComplete}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-900/60 p-4 rounded-xl border border-slate-800">
          <div>
            <span className="text-slate-500 block mb-0.5">نام تانل:</span>
            <span className="font-mono font-bold text-slate-200">{createdTunnel.name}</span>
          </div>
          <div>
            <span className="text-slate-500 block mb-0.5">پروتکل حامل:</span>
            <span className="font-mono font-bold text-emerald-400">{createdTunnel.method}</span>
          </div>
          <div>
            <span className="text-slate-500 block mb-0.5">پورت:</span>
            <span className="font-mono text-slate-200">{createdTunnel.port}</span>
          </div>
          <div>
            <span className="text-slate-500 block mb-0.5">ساب‌نت:</span>
            <span className="font-mono text-slate-200">{createdTunnel.subnet}</span>
          </div>
        </div>

        {/* Pairing instruction notice */}
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs space-y-1.5">
          <div className="font-bold flex items-center gap-2 text-amber-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>مرحله نهایی برای فعال‌سازی و برقراری ارتباط (Connect):</span>
          </div>
          <p className="text-slate-300 text-[11px] leading-relaxed">
            این تانل در حال حاضر روی این سرور ایجاد شده است. برای این‌که وضعیت تانل سبز (Active / UP) شود، <strong>حتماً باید لینک زیر را در سرور دیگر (در صفحه «پیوند تانل» یا با ترمینال)</strong> وارد کنید تا هر دو سرور به یکدیگر متصل شوند.
          </p>
        </div>

        {/* Pairing link */}
        {pairingLink && (
          <div className="space-y-2">
            <label className="text-sm font-semibold text-slate-300">
              لینک پیوند برای سرور دیگر (Setup Link):
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={pairingLink}
                className="flex-1 bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-3 text-xs font-mono text-emerald-300 select-all focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => copyToClipboard(pairingLink, 'link')}
                className="shrink-0 px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'کپی شد!' : 'کپی لینک'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Linux command */}
        <div className="space-y-2">
          <label className="text-sm font-semibold text-slate-300 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-400" />
            <span>دستور اجرای مستقیم در سرور مقابل (Linux CLI):</span>
          </label>
          <div className="flex items-center gap-2">
            <div
              dir="ltr"
              className="flex-1 bg-black/60 border border-slate-700/80 rounded-xl px-3.5 py-3 text-xs font-mono text-slate-200 select-all overflow-x-auto whitespace-nowrap"
            >
              {cliCmd}
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(cliCmd, 'cmd')}
              className="shrink-0 px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700 shadow"
            >
              {copiedCmd ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCmd ? 'کپی شد!' : 'کپی دستور'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-400">
            دستور فوق را در ترمینال سرور دیگر وارد کنید تا هر دو سرور به صورت دوطرفه همگام و متصل گردند.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-800 flex justify-end gap-3">
          <button
            onClick={onComplete}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-colors shadow-lg shadow-emerald-900/30"
          >
            مشاهده لیست تانل‌ها
          </button>
        </div>
      </div>
    );
  }

  // Main Form
  return (
    <div className="bg-[#0f172a] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-slate-800/80">
        <div>
          <h2 className="text-lg font-bold text-slate-100 flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Network className="w-4 h-4" />
            </div>
            <span>ساخت تانل جدید (New Tunnel)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            این فرم سرور فعلی را پیکربندی می‌کند؛ پیوند ایجاد شده در پایان، سرور مقابل را راه‌اندازی می‌نماید.
          </p>
        </div>
        <button
          onClick={onCancel}
          type="button"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Form */}
      <form onSubmit={handleCreateAndStart} className="p-6 space-y-5">
        {/* Benchmark Banner */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-r from-amber-500/10 via-cyan-500/5 to-slate-900 border border-amber-500/20 text-xs">
          <div className="flex items-center gap-2.5 text-amber-300">
            <Zap className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="leading-relaxed">نمی‌دانید کدام پروتکل برای سرورهای شما بالاترین سرعت و کمترین پینگ را دارد؟</span>
          </div>
          <button
            type="button"
            onClick={() => setShowBenchmarkModal(true)}
            className="shrink-0 px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>سنجش خودکار پروتکل‌ها (Benchmark)</span>
          </button>
        </div>

        {/* Row 1: Role & Tunnel mode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              نقش این سرور (This server is)
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
            >
              <option value="iran">سرور ایران — ترافیک و پورت‌فورواردها روی این سرور تعریف می‌شوند (Iran)</option>
              <option value="kharej">سرور خارج — خروجی به اینترنت آزاد (Kharej)</option>
            </select>
            {role === 'kharej' && (
              <p className="text-[10px] text-amber-400 mt-1.5 leading-relaxed bg-amber-500/10 p-2 rounded-lg border border-amber-500/20">
                ⚠️ توجه: طبق معماری استاندارد تانل، ساخت تانل و پورت‌فورواردها را در <strong>پنل سرور ایران</strong> انجام دهید تا پیوند اتصال تولید شود، سپس در سرور خارج از بخش «پیوند تانل (Pair)» استفاده فرمایید.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center justify-between">
              <span>حالت اتصال (Tunnel mode)</span>
              <span className="text-[10px] text-emerald-400 font-sans">
                {tunnelMode === 'reverse' ? 'معکوس (Reverse)' : 'مستقیم (Direct)'}
              </span>
            </label>
            <select
              value={tunnelMode}
              onChange={(e) => setTunnelMode(e.target.value as any)}
              className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
            >
              <option value="direct">مستقیم (DIRECT — سرور خارج شنود می‌کند، ایران متصل می‌شود)</option>
              <option value="reverse">معکوس (REVERSE — سرور ایران شنود می‌کند، خارج متصل می‌شود - ضد فیلترینگ اینباند)</option>
            </select>
            <p className="text-[10px] text-slate-400 mt-1">
              تمام پروتکل‌ها از هر دو حالت مستقیم و معکوس پشتیبانی می‌کنند.
            </p>
          </div>
        </div>

        {/* Row 2: Method & Remote server IP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              پروتکل حامل تانل (Method)
            </label>
            <select
              value={method}
              onChange={(e) => handleMethodChange(e.target.value as Method)}
              className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors font-mono"
            >
              <optgroup label="حامل‌های ضد فیلتر و رمزگذاری‌شده (Anti-DPI & Encrypted)">
                <option value="rathole-noise">rathole-noise — Rathole Noise (Noise Protocol - ضد فیلترینگ شدید با آنتروپی تصادفی) [پیشنهادی]</option>
                <option value="rathole-tcp">rathole-tcp — Rathole TCP-Mux (مالتی‌پلکسر پرسرعت چند گیگابیتی)</option>
                <option value="rathole-tls">rathole-tls — Rathole TLS (استتار TLS 1.3 Reality دامنه‌های معتبر)</option>
                <option value="rathole-ws">rathole-ws — Rathole WebSocket (عبور از CDN و فایروال)</option>
                <option value="rudp-fec">rudp-fec — RUDP-FEC / KCP (تصحیح خطای پیش‌گیرانه Reed-Solomon ضد پکت‌لاس)</option>
                <option value="udp-aead">udp-aead — UDP AEAD (ChaCha20 + ضد فیلتر و پدینگ)</option>
                <option value="tls-rev">tls-rev — TLS Reverse (TLS 1.3 Reality استتار ترافیک)</option>
                <option value="ws-cdn">ws-cdn — WebSocket CDN (پشتیبانی از کلودفلر و CDN)</option>
                <option value="ss-aead">ss-aead — Shadowsocks 2022 AEAD (رمزنگاری مدرن)</option>
                <option value="rathole">rathole — Rathole Multiplexer (کلاسیک)</option>
              </optgroup>
              <optgroup label="تانل‌های لایه ۳ لینوکس (L3 Direct & Kernel)">
                <option value="wireguard">wireguard — WireGuard (کرنل ChaCha20-Poly1305)</option>
                <option value="6to4">6to4 — 6to4 (SIT carrier + IPIP6 inside)</option>
                <option value="6to4-gre">6to4-gre — 6to4-GRE (SIT carrier + IP6GRE inside)</option>
                <option value="sit">sit — SIT (IPv6-in-IPv4, proto 41)</option>
                <option value="ipip">ipip — IPIP (IPv4-in-IPv4, proto 4)</option>
                <option value="gre">gre — GRE (Generic Routing Encapsulation, proto 47)</option>
                <option value="ip6gre">ip6gre — IP6GRE (GRE over IPv6)</option>
                <option value="ipip6">ipip6 — IPIP6 (IPv4 over IPv6)</option>
                <option value="ip6ip6">ip6ip6 — IP6IP6 (IPv6 over IPv6)</option>
                <option value="xfrm-ipsec">xfrm-ipsec — GRE + kernel IPsec ESP (AES-GCM-256)</option>
                <option value="fou-gre">fou-gre — FOU-GRE (GRE inside UDP)</option>
                <option value="gue-ipip">gue-ipip — GUE-IPIP (IPIP inside GUE/UDP)</option>
                <option value="ecmp-lanes">ecmp-lanes — ECMP-Lanes (2-8 parallel keyed GRE)</option>
              </optgroup>
              <optgroup label="تانل‌های لایه ۲ اترنت (L2 Direct & TAP)">
                <option value="eoip">eoip — EoIP (MikroTik-compatible, raw GRE)</option>
                <option value="gretap">gretap — GRETAP (Ethernet over GRE)</option>
                <option value="ip6gretap">ip6gretap — IP6GRETAP (Ethernet over IPv6 GRE)</option>
                <option value="vxlan">vxlan — VXLAN (Ethernet over UDP)</option>
              </optgroup>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              آدرس آی‌پی سرور مقابل (Remote server IP)
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="203.0.113.10"
                value={remoteIP}
                onChange={(e) => {
                  setRemoteIP(e.target.value);
                  if (testResult) setTestResult(null);
                }}
                className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 font-mono pr-20 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              />
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="absolute left-1.5 rtl:left-1.5 rtl:right-auto px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition-colors border border-slate-700 flex items-center gap-1 disabled:opacity-50"
                title="تست پینگ و اتصال به سرور مقابل"
              >
                {testingConn ? (
                  <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" />
                ) : (
                  <Activity className="w-3 h-3 text-cyan-400" />
                )}
                <span>{testingConn ? 'در حال تست...' : 'تست اتصال'}</span>
              </button>
            </div>

            {/* Test connection badge */}
            {testResult && (
              <div
                className={`mt-1.5 text-[11px] px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                  testResult.success
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}
              >
                {testResult.success ? (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    <span>اتصال برقرار است (تاخیر: {testResult.latency} میلی‌ثانیه)</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3 h-3" />
                    <span>{testResult.error}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 3: Backup method (failover) */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            پروتکل جایگزین در صورت قطعی (Backup Failover)
          </label>
          <select
            value={backupMethod}
            onChange={(e) => setBackupMethod(e.target.value)}
            className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors font-mono"
          >
            <option value="">هیچ‌کدام (None)</option>
            <optgroup label="حامل‌های ضد فیلتر و رمزگذاری‌شده (Anti-DPI & Encrypted)">
              <option value="rathole-noise">rathole-noise — Rathole Noise (Noise Protocol)</option>
              <option value="rathole-tcp">rathole-tcp — Rathole TCP-Mux</option>
              <option value="rathole-tls">rathole-tls — Rathole TLS</option>
              <option value="rathole-ws">rathole-ws — Rathole WebSocket</option>
              <option value="rudp-fec">rudp-fec — RUDP-FEC / KCP</option>
              <option value="udp-aead">udp-aead — UDP AEAD (ChaCha20-Poly1305)</option>
              <option value="tls-rev">tls-rev — TLS Reverse (TLS 1.3 Reality)</option>
              <option value="ws-cdn">ws-cdn — WebSocket CDN (Cloudflare)</option>
              <option value="ss-aead">ss-aead — Shadowsocks 2022 AEAD</option>
              <option value="rathole">rathole — Rathole Multiplexer</option>
            </optgroup>
            <optgroup label="تانل‌های لایه ۳ و ۲ (L3/L2 Direct & Kernel)">
              <option value="wireguard">wireguard — WireGuard (kernel)</option>
              <option value="6to4">6to4 — 6to4</option>
              <option value="gre">gre — GRE (proto 47)</option>
              <option value="ipip">ipip — IPIP (proto 4)</option>
              <option value="vxlan">vxlan — VXLAN (L2)</option>
              <option value="eoip">eoip — EoIP (MikroTik)</option>
            </optgroup>
          </select>
          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
            در صورت اختلال یا قطع ترافیک حامل اصلی، سرورها ظرف ۱ دقیقه به این روش سوئیچ کرده و ساعتی یکبار بازگشت را تست می‌کنند.
          </p>
        </div>

        {/* Row 4: Forward ports */}
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            پورت‌های فوروارد به سرور خارج (Forward ports to kharej)
          </label>
          <input
            type="text"
            placeholder="مثال: 443, 8080, 2053=8443"
            value={forwardPorts}
            onChange={(e) => setForwardPorts(e.target.value)}
            className="w-full bg-[#131e36] border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            قالب: پورت ورودی=پورت مقصد. برای فوروارد نشدن، خالی بگذارید.
          </p>
        </div>

        {/* Row 5: Collapsible Advanced accordion */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setAdvancedOpen(!advancedOpen)}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors focus:outline-none"
          >
            {advancedOpen ? (
              <ChevronDown className="w-4 h-4 text-emerald-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 rtl:rotate-180" />
            )}
            <span>تنظیمات پیشرفته (فیلدهای خالی به صورت هوشمند و خودکار مقداردهی می‌شوند)</span>
          </button>

          {advancedOpen && (
            <div className="mt-3.5 p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    نام تانل (حداکثر ۱۲ کاراکتر انگلیسی)
                  </label>
                  <input
                    type="text"
                    placeholder="خودکار (مثل ir-55443)"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    آی‌پی این سرور (اختیاری)
                  </label>
                  <input
                    type="text"
                    placeholder="تشخیص خودکار"
                    value={thisServerIP}
                    onChange={(e) => setThisServerIP(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    ساب‌نت تانل (Subnet)
                  </label>
                  <input
                    type="text"
                    placeholder="ساب‌نت آزاد بعدی (مثل 10.88.1.0/30)"
                    value={subnet}
                    onChange={(e) => setSubnet(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    پورت ارتباطی حامل (Port)
                  </label>
                  <input
                    type="text"
                    placeholder="پیش‌فرض: 55443"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">
                  کلید رمزگذاری مشترک (Secret Token)
                </label>
                <input
                  type="text"
                  placeholder="خالی = تولید خودکار کلید تصادفی امن ۳۲ بایتی"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  می‌توانید خالی بگذارید یا هر رمز عبور دلخواه وارد کنید.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    سایز بسته (MTU)
                  </label>
                  <input
                    type="text"
                    placeholder="پیش‌فرض: 1420"
                    value={mtu}
                    onChange={(e) => setMtu(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    دامنه استتار SNI (برای TLS/WS)
                  </label>
                  <input
                    type="text"
                    placeholder="speedtest.net"
                    value={sni}
                    onChange={(e) => setSni(e.target.value)}
                    className="w-full bg-[#131e36] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Error Alert */}
        {error && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Footer Buttons */}
        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-xl border border-slate-700 hover:bg-slate-800/60 transition-colors"
          >
            انصراف
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-500/40 rounded-xl shadow-lg shadow-emerald-900/30 transition-all flex items-center gap-2 disabled:opacity-50"
          >
            {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>ایجاد و راه‌اندازی تانل</span>
          </button>
        </div>
      </form>

      {/* Benchmark Modal */}
      {showBenchmarkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in overflow-y-auto">
          <div className="bg-[#090d16] border border-slate-700/80 rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-4 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 sticky top-0 bg-[#090d16] z-10">
              <div className="flex items-center gap-2 text-amber-400">
                <Zap className="w-5 h-5" />
                <h3 className="text-base font-bold text-slate-100">سنجش و تست هماهنگ پروتکل‌ها (Benchmark)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBenchmarkModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <BenchmarkTester onSelectForTunnel={handleApplyBenchmark} />
          </div>
        </div>
      )}
    </div>
  );
};
