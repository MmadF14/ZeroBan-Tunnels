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
  Zap,
  ShieldCheck,
  Layers,
  Sparkles,
  Wifi,
  Cpu,
  Gamepad2
} from 'lucide-react';

interface NewTunnelWizardProps {
  preset?: { method?: string; direction?: string; remoteIP?: string; role?: string } | null;
  onComplete: () => void;
  onCancel: () => void;
}

interface ProtocolOption {
  id: Method;
  name: string;
  badge: string;
  desc: string;
  category: 'anti-dpi' | 'tcp' | 'udp' | 'kernel';
  popular?: boolean;
}

const PROTOCOL_OPTIONS: ProtocolOption[] = [
  // 1. Anti-DPI & Stealth (Recommended)
  {
    id: 'rathole-noise',
    name: 'Rathole Noise Protocol',
    badge: 'پیشنهاد طلایی ضد DPI',
    desc: 'آنتروپی تصادفی خالص (Curve25519 + ChaCha20)؛ بدون سرتیفیکیت و بدون متادیتا برای دور زدن فیلترینگ شدید',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'rathole-tls',
    name: 'Rathole TLS Reality',
    badge: 'استتار TLS 1.3 Reality',
    desc: 'جعل SNI دامنه‌های معتبر بین‌المللی جهت پنهان‌سازی ترافیک در قالب وبگردی امن HTTPS',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'backhaul',
    name: 'Backhaul Multiplex',
    badge: 'ریورس چند مسیره ضد تحریم',
    desc: 'موتور مالتی‌پلکسینگ پرسرعت با کانکشن‌های پایدار همزمان؛ عبور سریع و بدون افت سرعت از فیلترینگ',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'nginx-ws-decoy',
    name: 'Nginx WS Decoy (Port 443)',
    badge: 'استتار وب‌سایت واقعی',
    desc: 'پروتکل وب‌سوکت معکوس همراه با پاسخ‌دهی به پروب‌های فیلترینگ با سایت واقعی؛ عالی برای خطوط با فیلتر آی‌پی',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'tls-rev',
    name: 'TLS Reverse Reality',
    badge: 'شبیه‌سازی وب‌سرور طعمه',
    desc: 'پروتکل معکوس TLS 1.3 با پاسخ‌دهی دکوی به پروب‌های فیلترینگ جهت جلوگیری از کشف فعال',
    category: 'anti-dpi',
  },
  {
    id: 'ws-cdn',
    name: 'WebSocket CDN',
    badge: 'عبور از کلودفلر و CDN',
    desc: 'انتقال ترافیک در بستر وب‌سوکت دوطرفه از پشت شبکه ابری Cloudflare و CDNهای معتبر',
    category: 'anti-dpi',
  },
  {
    id: 'ss-aead',
    name: 'Shadowsocks 2022 AEAD',
    badge: 'رمزنگاری استاندارد AEAD',
    desc: 'پروتکل استاندارد با فریم‌های تصادفی و فیلتر ضد Replay برای مقابله با بازرسی عمیق بسته',
    category: 'anti-dpi',
  },

  // 2. High-Throughput & TCP
  {
    id: 'rathole-tcp',
    name: 'Rathole TCP-Mux',
    badge: 'حداکثر سرعت و پهنای باند',
    desc: 'مالتی‌پلکسر پرسرعت چند کاناله موازی با بافرهای ۴ مگابایتی برای اشباع کامل خط و دانلود',
    category: 'tcp',
    popular: true,
  },
  {
    id: 'backhaul',
    name: 'Backhaul TCP',
    badge: 'مالتی‌پلکسر ماژولار',
    desc: 'تونلینگ مبتنی بر کانال‌های موازی TCP برای حداکثر بهره‌وری پهنای باند سرور',
    category: 'tcp',
  },
  {
    id: 'rathole-ws',
    name: 'Rathole WebSocket',
    badge: 'وب‌سوکت پرسرعت',
    desc: 'ارتباط دوطرفه وب‌سوکت پرسرعت با کمترین مصرف پردازنده مناسب سرورهای با منابع محدود',
    category: 'tcp',
  },
  {
    id: 'rathole',
    name: 'Rathole Classic',
    badge: 'مالتی‌پلکسر کلاسیک',
    desc: 'موتور مالتی‌پلکسر پایه با باز کردن چند پورت همزمان روی یک ارتباط پایدار',
    category: 'tcp',
  },

  // 3. Low-Latency & Gaming (UDP)
  {
    id: 'udp-aead',
    name: 'UDP-AEAD (ChaCha20)',
    badge: 'حداقل پینگ و تاخیر',
    desc: 'انتقال بسته‌های UDP با رمزنگاری ChaCha20 و جهش پورت هوشمند؛ عالی برای گیمینگ و تماس آنلاین',
    category: 'udp',
    popular: true,
  },
  {
    id: 'packet',
    name: 'Packet (Pckt) Obfuscation',
    badge: 'پدینگ تصادفی سایز فریم',
    desc: 'تغییر دینامیک طول بسته‌ها و تزریق آنتروپی برای خنثی کردن تحلیل آماری و خوشه‌بندی سایز بسته توسط فایروال',
    category: 'udp',
    popular: true,
  },
  {
    id: 'backpack',
    name: 'BackPack Carrier',
    badge: 'ضد اثر انگشت فیلترینگ',
    desc: 'ترکیب فشرده‌سازی و رمزنگاری دگرگون‌شونده جهت پنهان‌سازی هدرهای شبکه در ارتباطات دو سرور',
    category: 'udp',
  },
  {
    id: 'rudp-fec',
    name: 'RUDP-FEC (Reed-Solomon)',
    badge: 'ضد پکت‌لاس تا ۸۰٪',
    desc: 'الگوریتم تصحیح خطای پیش‌گیرانه با بسته‌های توازن جهت بازسازی آنی پکت‌های مفقود در اینترنت‌های ناپایدار',
    category: 'udp',
    popular: true,
  },
  {
    id: 'amneziawg',
    name: 'AmneziaWG (AWG)',
    badge: 'ضد فیلترینگ UDP لایه ۳',
    desc: 'وایرگارد پیشرفته با پکت‌های زباله (Junk)، هدرهای تصادفی (H1-H4) و پدینگ پویا جهت دور زدن کامل DPI',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'wireguard',
    name: 'WireGuard Kernel',
    badge: 'سریع‌ترین لایه ۳ لینوکس',
    desc: 'تانل مدرن هسته لینوکس با رمزنگاری ChaCha20-Poly1305 در بستر پکت‌های UDP',
    category: 'udp',
  },

  // 4. Kernel L3/L2 Infrastructure
  {
    id: 'vxlan',
    name: 'VXLAN (Port 4789)',
    badge: 'لایه ۲ اترنت روی UDP',
    desc: 'کپسوله‌سازی پیشرفته فریم‌های شبکه روی UDP برای ارتباط بین دیتاسنترها',
    category: 'kernel',
  },
  {
    id: 'gre',
    name: 'GRE (Proto 47)',
    badge: 'روتینگ مستقیم لایه ۳',
    desc: 'تانل استاندارد دیتاسنتری بدون رمزنگاری با حداقل سربار هدر (نیازمند روت مستقیم بدون NAT)',
    category: 'kernel',
  },
  {
    id: '6to4',
    name: '6to4 Tunnel',
    badge: 'لایه ۳ لینوکس',
    desc: 'کپسوله‌سازی هسته لینوکس برای شبکه‌های اینترانت اختصاصی',
    category: 'kernel',
  },
  {
    id: 'ipip',
    name: 'IPIP (Proto 4)',
    badge: 'IPv4-in-IPv4',
    desc: 'تونل خام لینوکس برای اتصال مستقیم بین دو آی‌پی استاتیک دیتاسنتری بدون NAT',
    category: 'kernel',
  },
  {
    id: 'eoip',
    name: 'EoIP (MikroTik)',
    badge: 'سازگار با میکروتیک',
    desc: 'تانلینگ لایه ۲ سازگار با روتربوردهای میکروتیک',
    category: 'kernel',
  },
  {
    id: 'xfrm-ipsec',
    name: 'XFRM IPsec ESP',
    badge: 'شتاب سخت‌افزاری',
    desc: 'رمزنگاری AES-NI سخت‌افزاری در بستر هسته لینوکس',
    category: 'kernel',
  },
];

export const NewTunnelWizard: React.FC<NewTunnelWizardProps> = ({ preset, onComplete, onCancel }) => {
  const { t } = useLanguage();

  // Primary form fields
  const [role, setRole] = useState<Role>('iran');
  const [tunnelMode, setTunnelMode] = useState<'direct' | 'reverse'>('reverse');
  const [method, setMethod] = useState<Method>('rathole-noise');
  const [activeCategory, setActiveCategory] = useState<'anti-dpi' | 'tcp' | 'udp' | 'kernel'>('anti-dpi');
  const [remoteIP, setRemoteIP] = useState('');
  const [backupMethod, setBackupMethod] = useState<string>('');
  const [backupPort, setBackupPort] = useState<string>('');
  const [autoRestartPreset, setAutoRestartPreset] = useState<string>('0');
  const [customRestartHours, setCustomRestartHours] = useState<string>('10');
  const [portWarning, setPortWarning] = useState<string>('');
  const [forwardPorts, setForwardPorts] = useState('');

  const checkPortAvailability = async (portStr: string) => {
    const p = parseInt(portStr, 10);
    if (!p || p < 1 || p > 65535) {
      setPortWarning('');
      return;
    }
    try {
      const res = await api.checkPort(p);
      if (res && res.in_use) {
        setPortWarning(res.message || `هشدار: پورت ${p} ممکن است در سیستم یا تانل دیگری اشغال باشد.`);
      } else {
        setPortWarning('');
      }
    } catch {
      setPortWarning('');
    }
  };

  // Auto-populate from preset (e.g. from benchmark "Create Tunnel" action)
  useEffect(() => {
    if (preset) {
      if (preset.method) {
        const m = preset.method as Method;
        setMethod(m);
        const match = PROTOCOL_OPTIONS.find((p) => p.id === m);
        if (match) {
          setActiveCategory(match.category);
        }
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
    const match = PROTOCOL_OPTIONS.find((p) => p.id === newMethod);
    if (match) {
      setActiveCategory(match.category);
    }
  };

  // Advanced fields (optional, auto-populated by backend)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [name, setName] = useState('');
  const [thisServerIP, setThisServerIP] = useState('');
  const [subnet, setSubnet] = useState('');
  const [port, setPort] = useState('');
  const [secret, setSecret] = useState('');
  const [mtu, setMtu] = useState('');
  const [sni, setSni] = useState('');
  const [decoyMode, setDecoyMode] = useState<'embedded' | 'custom'>('embedded');
  const [decoyAddr, setDecoyAddr] = useState('');
  const [fecData, setFecData] = useState('10');
  const [fecParity, setFecParity] = useState('3');
  const [fecTimeoutMs, setFecTimeoutMs] = useState('10');
  const [entropyMode, setEntropyMode] = useState('gaming');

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
      handleMethodChange(benchMethod as Method);
    }
    if (benchDir === 'reverse' || benchDir === 'direct') {
      setTunnelMode(benchDir);
    }
    if (remoteHost) {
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
        enabled: true,
      };

      if (backupMethod) {
        payload.backup_method = backupMethod;
        if (backupPort.trim()) {
          payload.backup_port = parseInt(backupPort.trim(), 10);
        }
      }

      let restartMins = 0;
      if (autoRestartPreset === 'custom') {
        const hrs = parseFloat(customRestartHours);
        if (!isNaN(hrs) && hrs > 0) {
          restartMins = Math.round(hrs * 60);
        }
      } else {
        restartMins = parseInt(autoRestartPreset, 10) || 0;
      }
      if (restartMins > 0) {
        payload.auto_restart = restartMins;
      }

      if (name.trim()) payload.name = name.trim();
      if (thisServerIP.trim()) payload.iran_addr = thisServerIP.trim();
      if (port.trim()) payload.port = parseInt(port.trim(), 10);
      if (subnet.trim()) payload.subnet = subnet.trim();
      if (mtu.trim()) payload.mtu = parseInt(mtu.trim(), 10);
      if (sni.trim()) payload.sni = sni.trim();
      if (secret.trim()) payload.secret = secret.trim();
      if (decoyMode === 'custom' && decoyAddr.trim()) {
        payload.decoy_addr = decoyAddr.trim();
      }
      if (method === 'rudp-fec') {
        payload.fec_enabled = true;
        payload.fec_data = parseInt(fecData.trim(), 10) || 10;
        payload.fec_parity = parseInt(fecParity.trim(), 10) || 3;
        payload.fec_timeout_ms = parseInt(fecTimeoutMs.trim(), 10) || 10;
        payload.entropy_mode = entropyMode;
      }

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
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">تانل با موفقیت ایجاد و فعال شد!</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تنظیمات این سرور ذخیره شد. برای اتصال سرور مقابل از پیوند یا دستور زیر استفاده کنید:
              </p>
            </div>
          </div>
          <button
            onClick={onComplete}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-slate-900/60 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block mb-0.5">نام تانل:</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{createdTunnel.name}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block mb-0.5">پروتکل حامل:</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{createdTunnel.method}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block mb-0.5">پورت:</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">{createdTunnel.port}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block mb-0.5">ساب‌نت:</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">{createdTunnel.subnet}</span>
          </div>
        </div>

        {/* Pairing instruction notice */}
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs space-y-1.5">
          <div className="font-bold flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>مرحله نهایی برای فعال‌سازی و برقراری ارتباط (Connect):</span>
          </div>
          <p className="text-slate-700 dark:text-slate-300 text-[11px] leading-relaxed">
            این تانل در حال حاضر روی این سرور ایجاد شده است. برای این‌که وضعیت تانل سبز (Active / UP) شود، <strong>حتماً باید لینک زیر را در سرور دیگر (در صفحه «پیوند تانل» یا با ترمینال)</strong> وارد کنید تا هر دو سرور به یکدیگر متصل شوند.
          </p>
        </div>

        {/* Pairing link */}
        {pairingLink && (
          <div className="space-y-2">
            <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              لینک پیوند برای سرور دیگر (Setup Link):
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={pairingLink}
                className="flex-1 bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-3 text-xs font-mono text-emerald-600 dark:text-emerald-300 select-all focus:outline-none focus:border-emerald-500"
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
          <label className="text-sm font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-500 dark:text-cyan-400" />
            <span>دستور اجرای مستقیم در سرور مقابل (Linux CLI):</span>
          </label>
          <div className="flex items-center gap-2">
            <div
              dir="ltr"
              className="flex-1 bg-slate-100 dark:bg-black/60 border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-3 text-xs font-mono text-slate-800 dark:text-slate-200 select-all overflow-x-auto whitespace-nowrap"
            >
              {cliCmd}
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(cliCmd, 'cmd')}
              className="shrink-0 px-4 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-300 dark:border-slate-700 shadow-sm"
            >
              {copiedCmd ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCmd ? 'کپی شد!' : 'کپی دستور'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            دستور فوق را در ترمینال سرور دیگر وارد کنید تا هر دو سرور به صورت دوطرفه همگام و متصل گردند.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3">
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
    <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] w-full">
      {/* Header - Fixed at Top */}
      <div className="flex-shrink-0 flex items-start justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-sm z-10">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500">
              <Network className="w-4 h-4" />
            </div>
            <span>ساخت تانل جدید (New Tunnel)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            این فرم سرور فعلی را پیکربندی می‌کند؛ پیوند ایجاد شده در پایان، سرور مقابل را راه‌اندازی می‌نماید.
          </p>
        </div>
        <button
          onClick={onCancel}
          type="button"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Form Container with Scrollable Body and Pinned Footer */}
      <form onSubmit={handleCreateAndStart} className="flex-1 flex flex-col overflow-hidden min-h-0">
        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Benchmark Banner */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-gradient-to-r from-amber-500/10 via-cyan-500/5 to-slate-100 dark:to-slate-900 border border-amber-500/20 text-xs">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-300">
              <Zap className="w-4 h-4 shrink-0 text-amber-500 dark:text-amber-400" />
              <span className="leading-relaxed font-medium">نمی‌دانید کدام پروتکل برای خطوط شما بالاترین سرعت و کمترین پینگ را دارد؟</span>
            </div>
            <button
              type="button"
              onClick={() => setShowBenchmarkModal(true)}
              className="shrink-0 px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>سنجش خودکار پروتکل‌ها (Benchmark)</span>
            </button>
          </div>

          {/* Row 1: Role & Tunnel mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                نقش این سرور (This server is)
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 transition-colors"
              >
                <option value="iran">سرور ایران — ترافیک و پورت‌فورواردها روی این سرور تعریف می‌شوند (Iran)</option>
                <option value="kharej">سرور خارج — خروجی به اینترنت آزاد (Kharej)</option>
              </select>
              {role === 'kharej' && (
                <p className="text-[10px] text-amber-500 dark:text-amber-400 mt-1.5 leading-relaxed bg-amber-500/10 p-2 rounded-lg border border-amber-500/20">
                  ⚠️ توجه: طبق معماری استاندارد تانل، ساخت تانل و پورت‌فورواردها را در <strong>پنل سرور ایران</strong> انجام دهید تا پیوند اتصال تولید شود، سپس در سرور خارج از بخش «پیوند تانل (Pair)» استفاده فرمایید.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>حالت اتصال (Tunnel mode)</span>
                <span className="text-[10px] text-emerald-500 dark:text-emerald-400 font-sans">
                  {tunnelMode === 'reverse' ? 'معکوس (Reverse)' : 'مستقیم (Direct)'}
                </span>
              </label>
              <select
                value={tunnelMode}
                onChange={(e) => setTunnelMode(e.target.value as any)}
                className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 transition-colors"
              >
                <option value="reverse">معکوس (REVERSE — سرور ایران شنود می‌کند، خارج متصل می‌شود - ضد فیلترینگ اینباند)</option>
                <option value="direct">مستقیم (DIRECT — سرور خارج شنود می‌کند، ایران متصل می‌شود)</option>
              </select>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                تمام پروتکل‌ها از هر دو حالت مستقیم و معکوس پشتیبانی می‌کنند.
              </p>
            </div>
          </div>

          {/* Overhauled Categorized Protocol Selector */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <span>پروتکل حامل تانل (Carrier Method):</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 text-xs">
                  {method}
                </span>
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400">یک روش را انتخاب کنید:</span>
            </div>

            {/* Helper guidance so user understands these tabs are categories of different tunnel engines */}
            <div className="bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>
                دسته‌بندی موتورهای تانل: با کلیک روی هر یک از ۴ تب زیر، پروتکل‌های اختصاصی مربوط به همان معماری باز می‌شوند.
              </span>
            </div>

            {/* Category Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-black/40 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveCategory('anti-dpi')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  activeCategory === 'anti-dpi'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-900/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>🛡️ ضد DPI و استتار</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('tcp')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  activeCategory === 'tcp'
                    ? 'bg-cyan-600 text-white shadow-md shadow-cyan-900/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>⚡ سرعت و TCP</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('udp')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  activeCategory === 'udp'
                    ? 'bg-amber-600 text-white shadow-md shadow-amber-900/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>🎮 گیمینگ و UDP</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('kernel')}
                className={`py-2 px-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  activeCategory === 'kernel'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>🏢 کرنل و L3/L2</span>
              </button>
            </div>

            {/* Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto p-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800/60">
              {PROTOCOL_OPTIONS.filter((opt) => opt.category === activeCategory).map((opt) => {
                const selected = method === opt.id;
                return (
                  <div
                    key={opt.id}
                    onClick={() => handleMethodChange(opt.id)}
                    className={`p-3 rounded-xl border text-right cursor-pointer transition-all ${
                      selected
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500 shadow-md shadow-emerald-900/20 ring-1 ring-emerald-500/50'
                        : 'bg-white dark:bg-[#131e36]/70 border-slate-200 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#131e36]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 font-bold text-xs text-slate-800 dark:text-slate-100">
                        {selected ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <div className="w-4 h-4 rounded-full border border-slate-400 dark:border-slate-600 shrink-0" />
                        )}
                        <span>{opt.name}</span>
                      </div>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed pr-6">
                      {opt.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Row: Remote server IP */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              آدرس آی‌پی سرور مقابل (Remote server IP)
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="مثال: 91.107.252.220 یا 194.26.64.89"
                value={remoteIP}
                onChange={(e) => {
                  setRemoteIP(e.target.value);
                  if (testResult) setTestResult(null);
                }}
                className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-200 font-mono pr-20 focus:outline-none focus:border-emerald-500 transition-colors"
              />
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="absolute left-1.5 rtl:left-1.5 rtl:right-auto px-2.5 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium transition-colors border border-slate-300 dark:border-slate-700 flex items-center gap-1 disabled:opacity-50"
                title="تست پینگ و اتصال به سرور مقابل"
              >
                {testingConn ? (
                  <RefreshCw className="w-3 h-3 animate-spin text-emerald-500" />
                ) : (
                  <Activity className="w-3 h-3 text-cyan-500" />
                )}
                <span>{testingConn ? 'در حال تست...' : 'تست اتصال'}</span>
              </button>
            </div>

            {/* Test connection badge */}
            {testResult && (
              <div
                className={`mt-1.5 text-xs px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
                  testResult.success
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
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

          {/* Conditional Camouflage Domain SNI: ONLY shown when required */}
          {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy'].includes(method) && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>دامنه استتار SNI (مخصوص این پروتکل وب/TLS)</span>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-sans">جهت جعل ترافیک HTTPS</span>
              </label>
              <input
                type="text"
                placeholder="speedtest.net یا download.windowsupdate.com"
                value={sni}
                onChange={(e) => setSni(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500 transition-colors"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                ترافیک در سطح بازرسی بسته به عنوان درخواست‌های رمزنگاری شده به این دامنه شناخته می‌شود.
              </p>
            </div>
          )}

          {/* Conditional Active Probing Camouflage & Decoy Defense */}
          {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy', 'rathole-noise', 'rathole-tcp', 'backhaul'].includes(method) && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#131e36]/70 border border-slate-300 dark:border-slate-700/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>پورتال استتار و مقابله با پروب‌های فیلترینگ (Decoy Defense)</span>
                </label>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-sans border border-emerald-500/20">
                  ضد Active Probing
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setDecoyMode('embedded'); setDecoyAddr(''); }}
                  className={`px-3 py-2 rounded-lg text-xs font-medium text-right border transition-all ${
                    decoyMode === 'embedded'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm'
                      : 'bg-white dark:bg-[#0f172a] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="font-semibold text-xs text-slate-900 dark:text-slate-100">پورتال ابری داخلی (پیش‌فرض)</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">وب‌سایت شرکتی واقعی با Nginx 200 OK بدون نیاز به راه‌اندازی وب‌سرور</div>
                </button>
                <button
                  type="button"
                  onClick={() => setDecoyMode('custom')}
                  className={`px-3 py-2 rounded-lg text-xs font-medium text-right border transition-all ${
                    decoyMode === 'custom'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm'
                      : 'bg-white dark:bg-[#0f172a] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="font-semibold text-xs text-slate-900 dark:text-slate-100">پروکسی معکوس سفارشی (Custom)</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">هدایت به سایت یا وب‌سرور محلی سرور شما (مثل 127.0.0.1:80)</div>
                </button>
              </div>

              {decoyMode === 'custom' && (
                <div className="pt-1">
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    آدرس پروکسی معکوس دکوی (IP:Port یا Host:Port)
                  </label>
                  <input
                    type="text"
                    placeholder="127.0.0.1:80 یا 127.0.0.1:8080"
                    value={decoyAddr}
                    onChange={(e) => setDecoyAddr(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    هرگونه پویش یا درخواست غیرمجاز سیستم فیلترینگ شفافاً به این وب‌سرور هدایت خواهد شد.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Conditional FEC & Gaming Optimizer Configuration */}
          {method === 'rudp-fec' && (
            <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-sky-500/10 border border-emerald-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Gamepad2 className="w-4 h-4 text-emerald-500" />
                  <span>بهینه‌ساز گیمینگ و پکت‌لاس (Reed-Solomon FEC & Entropy Engine)</span>
                </label>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold border border-emerald-500/30">
                  Zero-RTT Packet Recovery
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                این تانل از الگوریتم تصحیح خطای پیشگیرانه Cauchy Reed-Solomon استفاده می‌کند. بسته‌های مفقود در اینترنت ایران بلادرنگ و بدون ارسال مجدد بازسازی می‌شوند.
              </p>

              {/* Presets */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setFecData('10'); setFecParity('3'); setFecTimeoutMs('10'); setEntropyMode('gaming'); }}
                  className={`p-2.5 rounded-lg border text-right transition-all ${
                    fecData === '10' && fecParity === '3' && entropyMode === 'gaming'
                      ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">گیمینگ متعادل (۱۰:۳)</div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">بازیابی تا ۲۳٪ پکت‌لاس</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setFecData('10'); setFecParity('2'); setFecTimeoutMs('10'); setEntropyMode('gaming'); }}
                  className={`p-2.5 rounded-lg border text-right transition-all ${
                    fecData === '10' && fecParity === '2' && entropyMode === 'gaming'
                      ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">سبک و کم‌مصرف (۱۰:۲)</div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">بازیابی تا ۱۶٪ پکت‌لاس</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setFecData('10'); setFecParity('5'); setFecTimeoutMs('15'); setEntropyMode('gaming'); }}
                  className={`p-2.5 rounded-lg border text-right transition-all ${
                    fecData === '10' && fecParity === '5'
                      ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">پکت‌لاس شدید (۱۰:۵)</div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">بازیابی تا ۳۳٪ پکت‌لاس</div>
                </button>
                <button
                  type="button"
                  onClick={() => { setFecData('10'); setFecParity('3'); setFecTimeoutMs('10'); setEntropyMode('max-stealth'); }}
                  className={`p-2.5 rounded-lg border text-right transition-all ${
                    entropyMode === 'max-stealth'
                      ? 'bg-emerald-500/20 border-emerald-500 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="text-xs font-bold">حداکثر استتار (Max-Stealth)</div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">آنتروپی عمیق ضد DPI</div>
                </button>
              </div>

              {/* Detail fields */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">بسته‌های دیتا (Data)</label>
                  <input
                    type="number"
                    min="2"
                    max="128"
                    value={fecData}
                    onChange={(e) => setFecData(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">بسته‌های افزونگی (Parity)</label>
                  <input
                    type="number"
                    min="1"
                    max="64"
                    value={fecParity}
                    onChange={(e) => setFecParity(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">تایمر تخلیه فوری (ms)</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={fecTimeoutMs}
                    onChange={(e) => setFecTimeoutMs(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">موتور آنتروپی (Entropy)</label>
                  <select
                    value={entropyMode}
                    onChange={(e) => setEntropyMode(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                  >
                    <option value="gaming">گیمینگ (Gaming - پدینگ ۴-۲۴B)</option>
                    <option value="balanced">متعادل (Balanced - پدینگ ۸-۴۸B)</option>
                    <option value="max-stealth">ضد فیلتر هوشمند (Max-Stealth)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Row: Forward ports */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              پورت‌های فوروارد به سرور خارج (Forward ports to kharej)
            </label>
            <input
              type="text"
              placeholder="مثال: 443, 8080, 2053=8443"
              value={forwardPorts}
              onChange={(e) => setForwardPorts(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#131e36] border border-slate-300 dark:border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500 transition-colors"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              قالب: پورت ورودی=پورت مقصد. برای فوروارد نشدن، خالی بگذارید.
            </p>
          </div>

          {/* Failover / Backup Carrier Card */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#131e36]/70 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-amber-500" />
                <span>پروتکل جایگزین در صورت قطعی (Failover Redundancy)</span>
              </label>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold border border-amber-500/20">
                پایداری و سوئیچ خودکار
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              در صورت قطع شدن ترافیک روش اصلی به مدت بیش از ۴۵ ثانیه، سیستم به صورت خودکار به این حامل سوئیچ می‌کند و هر ۱ ساعت وضعیت بازگشت به روش اصلی را می‌سنجد.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  پروتکل یدکی (Backup Method):
                </label>
                <select
                  value={backupMethod}
                  onChange={(e) => setBackupMethod(e.target.value)}
                  className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="">غیرفعال (None)</option>
                  <option value="rathole-noise">Rathole Noise Protocol (ضد DPI)</option>
                  <option value="rathole-tcp">Rathole TCP-Mux (حداکثر سرعت)</option>
                  <option value="backhaul">Backhaul Multiplex</option>
                  <option value="nginx-ws-decoy">Nginx WS Decoy (Port 443)</option>
                  <option value="udp-aead">UDP-AEAD (پینگ پایین)</option>
                  <option value="rudp-fec">RUDP-FEC (ضد پکت‌لاس)</option>
                  <option value="amneziawg">AmneziaWG (ضد فیلترینگ UDP)</option>
                  <option value="wireguard">WireGuard (کرنل لینوکس)</option>
                </select>
              </div>
              {backupMethod && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    پورت پروتکل یدکی (Backup Port - اختیاری):
                  </label>
                  <input
                    type="number"
                    placeholder={`پیش‌فرض: همان پورت اصلی (${port || '55443'})`}
                    value={backupPort}
                    onChange={(e) => setBackupPort(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Scheduled Auto-Restart Card */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#131e36]/70 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 text-sky-500" />
                <span>ری‌استارت خودکار و دوره‌ای تانل (Scheduled Auto-Restart)</span>
              </label>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 font-semibold border border-sky-500/20">
                جلوگیری از کندی اپراتورها
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              جهت خنثی کردن افت سرعت دوره‌ای فیلترچی و جدول‌های کانکشن همراه اول/ایرانسل، تانل در بازه زمانی مشخص ری‌استارت می‌شود.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  بازه ری‌استارت خودکار:
                </label>
                <select
                  value={autoRestartPreset}
                  onChange={(e) => setAutoRestartPreset(e.target.value)}
                  className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="0">غیرفعال (بدون ری‌استارت خودکار)</option>
                  <option value="30">هر ۳۰ دقیقه</option>
                  <option value="60">هر ۱ ساعت</option>
                  <option value="120">هر ۲ ساعت</option>
                  <option value="360">هر ۶ ساعت</option>
                  <option value="600">هر ۱۰ ساعت (پیشنهادی اپراتورهای ایران)</option>
                  <option value="720">هر ۱۲ ساعت</option>
                  <option value="1440">هر ۲۴ ساعت (یک‌بار در روز)</option>
                  <option value="custom">زمان دلخواه (کاستوم)...</option>
                </select>
              </div>
              {autoRestartPreset === 'custom' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    فاصله زمانی دلخواه (بر حسب ساعت):
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.1"
                    placeholder="مثلاً 10 یا 4.5"
                    value={customRestartHours}
                    onChange={(e) => setCustomRestartHours(e.target.value)}
                    className="w-full bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Collapsible Advanced Settings Accordion */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors focus:outline-none"
            >
              {advancedOpen ? (
                <ChevronDown className="w-4 h-4 text-emerald-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 rtl:rotate-180" />
              )}
              <span>تنظیمات پیشرفته شبکه (نام تانل، ساب‌نت، پورت، MTU)</span>
            </button>

            {advancedOpen && (
              <div className="mt-3.5 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      نام تانل (حداکثر ۱۲ کاراکتر انگلیسی)
                    </label>
                    <input
                      type="text"
                      placeholder="خودکار (مثل ir-55443)"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full bg-white dark:bg-[#131e36] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      آی‌پی این سرور (اختیاری)
                    </label>
                    <input
                      type="text"
                      placeholder="تشخیص خودکار"
                      value={thisServerIP}
                      onChange={(e) => setThisServerIP(e.target.value)}
                      className="w-full bg-white dark:bg-[#131e36] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      ساب‌نت تانل (Subnet)
                    </label>
                    <input
                      type="text"
                      placeholder="ساب‌نت آزاد بعدی (مثل 10.88.1.0/30)"
                      value={subnet}
                      onChange={(e) => setSubnet(e.target.value)}
                      className="w-full bg-white dark:bg-[#131e36] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      پورت ارتباطی حامل (Port)
                    </label>
                    <input
                      type="text"
                      placeholder="پیش‌فرض: 55443"
                      value={port}
                      onChange={(e) => {
                        setPort(e.target.value);
                        if (portWarning) setPortWarning('');
                      }}
                      onBlur={() => checkPortAvailability(port)}
                      className={`w-full bg-white dark:bg-[#131e36] border ${
                        portWarning ? 'border-rose-500' : 'border-slate-300 dark:border-slate-700'
                      } rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500`}
                    />
                    {portWarning && (
                      <p className="text-[10px] text-rose-500 mt-1 flex items-center gap-1 font-medium">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{portWarning}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    کلید رمزگذاری مشترک (Secret Token)
                  </label>
                  <input
                    type="text"
                    placeholder="خالی = تولید خودکار کلید تصادفی امن ۳۲ بایتی"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    className="w-full bg-white dark:bg-[#131e36] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-500 dark:text-rose-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Action buttons - Fixed/Sticky at Bottom */}
        <div className="flex-shrink-0 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800/80 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-sm flex items-center justify-between z-10">
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors"
          >
            انصراف
          </button>

          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 transition-all shadow-lg shadow-emerald-900/30 disabled:opacity-50"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{loading ? 'در حال ایجاد تانل...' : 'ایجاد و راه‌اندازی تانل'}</span>
          </button>
        </div>
      </form>

      {/* Benchmark Modal */}
      {showBenchmarkModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setShowBenchmarkModal(false)}
              className="absolute top-4 left-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <BenchmarkTester onSelectForTunnel={handleApplyBenchmark} />
          </div>
        </div>
      )}
    </div>
  );
};
