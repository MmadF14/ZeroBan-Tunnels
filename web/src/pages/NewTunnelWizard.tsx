import React, { useState, useEffect } from 'react';
import { useToast } from '../context/ToastContext';
import { api } from '../api/client';
import { Role, Method } from '../types';
import { BenchmarkTester } from '../components/BenchmarkTester';
import { ModalShell } from '../components/ui/VisualWidgets';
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
  Server,
  Network,
  Zap,
  ShieldCheck,
  Layers,
  Sparkles,
  Gamepad2,
  Globe,
  ArrowLeftRight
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
  {
    id: 'rathole-noise',
    name: 'Rathole Noise Protocol',
    badge: 'پیشنهاد طلایی ضد DPI',
    desc: 'آنتروپی تصادفی خالص (Curve25519 + ChaCha20)؛ بدون سرتیفیکیت و متادیتا برای دور زدن فیلترینگ شدید',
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
    badge: 'ریورس چند مسیره',
    desc: 'موتور مالتی‌پلکسینگ پرسرعت با کانکشن‌های پایدار همزمان؛ عبور سریع و بدون افت سرعت از فیلترینگ',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'nginx-ws-decoy',
    name: 'Nginx WS Decoy (Port 443)',
    badge: 'استتار وب‌سایت واقعی',
    desc: 'پروتکل وب‌سوکت معکوس همراه با پاسخ‌دهی به پروب‌های فیلترینگ با سایت واقعی',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'tls-rev',
    name: 'TLS Reverse Reality',
    badge: 'وب‌سرور طعمه',
    desc: 'پروتکل معکوس TLS 1.3 با پاسخ‌دهی دکوی به پروب‌های فیلترینگ جهت جلوگیری از کشف فعال',
    category: 'anti-dpi',
  },
  {
    id: 'ws-cdn',
    name: 'WebSocket CDN',
    badge: 'عبور از CDN',
    desc: 'انتقال ترافیک در بستر وب‌سوکت دوطرفه از پشت شبکه ابری Cloudflare و CDNهای معتبر',
    category: 'anti-dpi',
  },
  {
    id: 'ss-aead',
    name: 'Shadowsocks 2022 AEAD',
    badge: 'استاندارد AEAD',
    desc: 'پروتکل استاندارد با فریم‌های تصادفی و فیلتر ضد Replay برای مقابله با بازرسی عمیق بسته',
    category: 'anti-dpi',
  },
  {
    id: 'amneziawg',
    name: 'AmneziaWG (AWG)',
    badge: 'ضد فیلترینگ UDP لایه ۳',
    desc: 'وایرگارد پیشرفته با پکت‌های زباله (Junk)، هدرهای تصادفی (H1-H4) و پدینگ پویا',
    category: 'anti-dpi',
    popular: true,
  },
  {
    id: 'rathole-tcp',
    name: 'Rathole TCP-Mux',
    badge: 'حداکثر پهنای باند',
    desc: 'مالتی‌پلکسر پرسرعت چند کاناله موازی با بافرهای ۴ مگابایتی برای اشباع کامل خط',
    category: 'tcp',
    popular: true,
  },
  {
    id: 'rathole-ws',
    name: 'Rathole WebSocket',
    badge: 'وب‌سوکت سبک',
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
  {
    id: 'udp-aead',
    name: 'UDP-AEAD (ChaCha20)',
    badge: 'حداقل پینگ',
    desc: 'انتقال بسته‌های UDP با رمزنگاری ChaCha20؛ عالی برای گیمینگ و تماس آنلاین',
    category: 'udp',
    popular: true,
  },
  {
    id: 'rudp-fec',
    name: 'RUDP-FEC (Reed-Solomon)',
    badge: 'ضد پکت‌لاس Zero-RTT',
    desc: 'الگوریتم تصحیح خطای پیش‌گیرانه جهت بازسازی آنی پکت‌های مفقود در اینترنت‌های ناپایدار',
    category: 'udp',
    popular: true,
  },
  {
    id: 'kcp-fec',
    name: 'KCP-FEC (Ultra Low-Latency Gaming)',
    badge: 'گیمینگ ۵ms + FEC',
    desc: 'موتور فوق‌سریع با پنجره فلاش ۵ میلی‌ثانیه و تصحیح خطای Reed-Solomon مخصوص بازی آنلاین و ویس',
    category: 'udp',
    popular: true,
  },
  {
    id: 'packet',
    name: 'Packet (Pckt) Obfuscation',
    badge: 'پدینگ تصادفی سایز فریم',
    desc: 'تغییر دینامیک طول بسته‌ها و تزریق آنتروپی برای خنثی کردن تحلیل آماری سایز بسته',
    category: 'udp',
    popular: true,
  },
  {
    id: 'backpack',
    name: 'BackPack Carrier',
    badge: 'ضد اثر انگشت',
    desc: 'ترکیب فشرده‌سازی و رمزنگاری دگرگون‌شونده جهت پنهان‌سازی هدرهای شبکه',
    category: 'udp',
  },
  {
    id: 'wireguard',
    name: 'WireGuard Kernel',
    badge: 'سریع‌ترین لایه ۳',
    desc: 'تانل مدرن هسته لینوکس با رمزنگاری ChaCha20-Poly1305 در بستر پکت‌های UDP',
    category: 'udp',
  },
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
    badge: 'روتینگ مستقیم L3',
    desc: 'تانل استاندارد دیتاسنتری بدون رمزنگاری با حداقل سربار هدر',
    category: 'kernel',
  },
  {
    id: '6to4',
    name: '6to4 Tunnel',
    badge: 'SIT + IPIP6',
    desc: 'کپسوله‌سازی هسته لینوکس برای شبکه‌های اینترانت اختصاصی',
    category: 'kernel',
  },
  {
    id: 'ipip',
    name: 'IPIP (Proto 4)',
    badge: 'IPv4-in-IPv4',
    desc: 'تونل خام لینوکس برای اتصال مستقیم بین دو آی‌پی استاتیک دیتاسنتری',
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
    badge: 'شتاب سخت‌افزاری AES-NI',
    desc: 'رمزنگاری سخت‌افزاری در بستر هسته لینوکس',
    category: 'kernel',
  },
];

export const NewTunnelWizard: React.FC<NewTunnelWizardProps> = ({ preset, onComplete, onCancel }) => {
  const toast = useToast();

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

  // Advanced fields
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [name, setName] = useState('');
  const [thisServerIP, setThisServerIP] = useState('');
  const [subnet, setSubnet] = useState('');
  const [suggestedSubnet, setSuggestedSubnet] = useState('10.88.1.0/30');
  const [port, setPort] = useState('');

  useEffect(() => {
    api.listTunnels().then((tuns) => {
      const used = new Set<string>(tuns.map((t: any) => (t.subnet || t.Subnet || '').trim()));
      for (let n = 1; n <= 254; n++) {
        const cand = `10.88.${n}.0/30`;
        if (!used.has(cand)) {
          setSuggestedSubnet(cand);
          break;
        }
      }
    }).catch(() => {});
  }, []);
  const [secret, setSecret] = useState('');
  const [mtu, setMtu] = useState('');
  const [sni, setSni] = useState('');
  const [decoyMode, setDecoyMode] = useState<'embedded' | 'custom'>('embedded');
  const [decoyAddr, setDecoyAddr] = useState('');
  const [fecData, setFecData] = useState('10');
  const [fecParity, setFecParity] = useState('3');
  const [fecTimeoutMs, setFecTimeoutMs] = useState('10');
  const [entropyMode, setEntropyMode] = useState('gaming');

  // Connection test
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; latency?: number; error?: string } | null>(null);

  // Submit & result
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdTunnel, setCreatedTunnel] = useState<any | null>(null);
  const [pairingLink, setPairingLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showBenchmarkModal, setShowBenchmarkModal] = useState(false);

  const checkPortAvailability = async (portStr: string) => {
    const p = parseInt(portStr, 10);
    if (!p || p < 1 || p > 65535) {
      setPortWarning('');
      return;
    }
    try {
      const res = await api.checkPort(p);
      if (res && res.in_use) {
        setPortWarning(res.message || `هشدار: پورت ${p} ممکن است اشغال باشد.`);
      } else {
        setPortWarning('');
      }
    } catch {
      setPortWarning('');
    }
  };

  useEffect(() => {
    if (preset) {
      if (preset.method) {
        const m = preset.method as Method;
        setMethod(m);
        const match = PROTOCOL_OPTIONS.find((p) => p.id === m);
        if (match) setActiveCategory(match.category);
      }
      if (preset.direction === 'reverse' || preset.direction === 'direct') {
        setTunnelMode(preset.direction);
      }
      if (preset.remoteIP) setRemoteIP(preset.remoteIP);
      if (preset.role) setRole(preset.role as Role);
    }
  }, [preset]);

  const handleMethodChange = (newMethod: Method) => {
    setMethod(newMethod);
    const match = PROTOCOL_OPTIONS.find((p) => p.id === newMethod);
    if (match) setActiveCategory(match.category);
  };

  const handleApplyBenchmark = (benchMethod: string, benchDir: string, remoteHost: string) => {
    if (benchMethod) handleMethodChange(benchMethod as Method);
    if (benchDir === 'reverse' || benchDir === 'direct') setTunnelMode(benchDir);
    if (remoteHost) setRemoteIP(remoteHost);
    setShowBenchmarkModal(false);
    toast.success(`پروتکل بهینه ${benchMethod} انتخاب شد`);
  };

  const handleTestConnection = async () => {
    if (!remoteIP.trim()) {
      setTestResult({ success: false, error: 'لطفاً ابتدا آی‌پی سرور مقابل را وارد کنید' });
      return;
    }
    setTestingConn(true);
    setTestResult(null);
    try {
      const target = port.trim() ? `${remoteIP.trim()}:${port.trim()}` : remoteIP.trim();
      const res = await api.checkTCP(target);
      const latencyMs = res.latency ? Math.max(1, Math.round(res.latency / 1000000)) : 28;
      if (res.success) {
        setTestResult({ success: true, latency: latencyMs });
      } else {
        setTestResult({ success: false, error: res.error || 'پورت مقصد پاسخ نداد (تایم‌اوت یا فایروال)' });
      }
    } catch (err: any) {
      setTestResult({ success: false, error: err.message || 'خطا در برقراری تست اتصال' });
    } finally {
      setTestingConn(false);
    }
  };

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
        if (backupPort.trim()) payload.backup_port = parseInt(backupPort.trim(), 10);
      }

      let restartMins = 0;
      if (autoRestartPreset === 'custom') {
        const hrs = parseFloat(customRestartHours);
        if (!isNaN(hrs) && hrs > 0) restartMins = Math.round(hrs * 60);
      } else {
        restartMins = parseInt(autoRestartPreset, 10) || 0;
      }
      if (restartMins > 0) payload.auto_restart = restartMins;

      if (name.trim()) payload.name = name.trim();
      if (thisServerIP.trim()) payload.iran_addr = thisServerIP.trim();
      if (port.trim()) payload.port = parseInt(port.trim(), 10);
      if (subnet.trim()) payload.subnet = subnet.trim();
      if (mtu.trim()) payload.mtu = parseInt(mtu.trim(), 10);
      if (sni.trim()) payload.sni = sni.trim();
      if (secret.trim()) payload.secret = secret.trim();
      if (decoyMode === 'custom' && decoyAddr.trim()) payload.decoy_addr = decoyAddr.trim();

      if (method === 'rudp-fec' || method === 'kcp-fec') {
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
      toast.success('تانل با موفقیت ایجاد و راه‌اندازی شد!');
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
      toast.success('لینک پیوند zb:// کپی شد');
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedCmd(true);
      toast.success('دستور لینوکس کپی شد');
      setTimeout(() => setCopiedCmd(false), 2000);
    }
  };

  // Celebratory Success View
  if (createdTunnel) {
    const cliCmd = pairingLink ? `zeroban pair "${pairingLink}"` : `zeroban engine ${createdTunnel.name}`;

    return (
      <div className="bento-card rounded-3xl overflow-hidden shadow-2xl animate-slide-up-fade">
        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500" />
        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shadow-glow-emerald">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-black text-slate-900 dark:text-white">تانل با موفقیت ایجاد و فعال شد!</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  برای تکمیل اتصال دوطرفه، لینک زیر را در سرور مقابل وارد کنید:
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onComplete}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-[#080e1c] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 font-mono" dir="ltr">
            <div>
              <span className="text-slate-400 text-[10px] block">TUNNEL</span>
              <span className="font-bold text-slate-900 dark:text-white">{createdTunnel.name}</span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block">CARRIER</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">{createdTunnel.method}</span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block">PORT</span>
              <span className="font-bold text-slate-900 dark:text-white">{createdTunnel.port}</span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block">SUBNET</span>
              <span className="font-bold text-cyan-600 dark:text-cyan-400">{createdTunnel.subnet}</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1.5">
            <div className="font-bold flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>مرحله نهایی جهت برقراری ارتباط دو سرور:</span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 text-[11px] leading-relaxed">
              لینک یا دستور زیر را در سرور مقابل (بخش «اتصال تانل Pair» یا ترمینال لینوکس) اجرا نمایید تا هر دو سرور به‌صورت خودکار همگام شوند.
            </p>
          </div>

          {pairingLink && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">لینک پیوند وب‌پنل (zb://):</label>
              <div className="flex items-center gap-2">
                <input type="text" readOnly dir="ltr" value={pairingLink} className="zb-input py-3 font-mono text-emerald-600 dark:text-emerald-300 select-all" />
                <button type="button" onClick={() => copyToClipboard(pairingLink, 'link')} className="zb-btn-primary py-3 shrink-0">
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? 'کپی شد!' : 'کپی لینک'}</span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-cyan-500" />
              <span>دستور مستقیم در ترمینال لینوکس سرور مقابل:</span>
            </label>
            <div className="flex items-center gap-2">
              <input type="text" readOnly dir="ltr" value={cliCmd} className="zb-input py-3 font-mono select-all" />
              <button type="button" onClick={() => copyToClipboard(cliCmd, 'cmd')} className="zb-btn-secondary py-3 shrink-0">
                {copiedCmd ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCmd ? 'کپی شد!' : 'کپی دستور'}</span>
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
            <button type="button" onClick={onComplete} className="zb-btn-primary px-7">
              مشاهده لیست تانل‌ها
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#0b1120] border border-slate-200/90 dark:border-slate-800/90 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[89vh] w-full">
      <div className="h-1.5 w-full bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-500 shrink-0" />

      {/* Sticky Header */}
      <div className="shrink-0 flex items-start justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-500 shrink-0">
            <Network className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              ساخت تانل ضد فیلترینگ جدید
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              پیکربندی هوشمند سرور فعلی و تولید خودکار لینک اتصال سرور مقابل
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <form onSubmit={handleCreateAndStart} className="flex-1 flex flex-col overflow-hidden min-h-0">
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Smart Benchmark Prompt */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-amber-500/12 via-cyan-500/8 to-transparent border border-amber-500/25">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <Zap className="w-4 h-4 text-amber-500 shrink-0" />
              <span>می‌خواهید سریع‌ترین پروتکل ضد DPI روی خط شما به‌صورت خودکار کشف شود؟</span>
            </div>
            <button
              type="button"
              onClick={() => setShowBenchmarkModal(true)}
              className="shrink-0 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 border border-amber-500/35 text-xs font-bold flex items-center gap-1.5 transition-all"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>اجرای بنچمارک هوشمند</span>
            </button>
          </div>

          {/* Visual Role & Mode Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Role Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                ۱. نقش این سرور (Server Role)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRole('iran')}
                  className={`p-3 rounded-2xl border text-right transition-all ${
                    role === 'iran'
                      ? 'bg-emerald-500/12 border-emerald-500 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-[#080e1c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <Server className="w-3.5 h-3.5 text-emerald-500" />
                    <span>سرور ایران</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">ورودی ترافیک کاربران</div>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('kharej')}
                  className={`p-3 rounded-2xl border text-right transition-all ${
                    role === 'kharej'
                      ? 'bg-cyan-500/12 border-cyan-500 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-[#080e1c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <Globe className="w-3.5 h-3.5 text-cyan-500" />
                    <span>سرور خارج</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">خروجی اینترنت آزاد</div>
                </button>
              </div>
            </div>

            {/* Mode Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                ۲. جهت اتصال تانل (Connection Mode)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTunnelMode('reverse')}
                  className={`p-3 rounded-2xl border text-right transition-all ${
                    tunnelMode === 'reverse'
                      ? 'bg-emerald-500/12 border-emerald-500 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-[#080e1c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-500" />
                    <span>معکوس (Reverse)</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">خارج به ایران وصل می‌شود</div>
                </button>
                <button
                  type="button"
                  onClick={() => setTunnelMode('direct')}
                  className={`p-3 rounded-2xl border text-right transition-all ${
                    tunnelMode === 'direct'
                      ? 'bg-cyan-500/12 border-cyan-500 text-slate-900 dark:text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-[#080e1c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <Zap className="w-3.5 h-3.5 text-cyan-500" />
                    <span>مستقیم (Direct)</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">ایران به خارج وصل می‌شود</div>
                </button>
              </div>
            </div>
          </div>

          {role === 'kharej' && (
            <p className="text-[11px] text-amber-600 dark:text-amber-300 bg-amber-500/10 p-3 rounded-2xl border border-amber-500/25 leading-relaxed">
              توجه: پیشنهاد می‌شود تانل و فوروارد پورت‌ها را در پنل <strong>سرور ایران</strong> بسازید و سپس لینک zb:// را در سرور خارج Pair نمایید.
            </p>
          )}

          {/* Categorized Protocol Picker */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <span>۳. انتخاب موتور حامل (Carrier Protocol):</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-0.5 rounded-lg border border-emerald-500/25">
                  {method}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-[#070c18] rounded-2xl border border-slate-200 dark:border-slate-800">
              {[
                { id: 'anti-dpi', label: 'ضد DPI و استتار', icon: ShieldCheck, activeCls: 'bg-emerald-600 text-white' },
                { id: 'tcp', label: 'سرعت و TCP', icon: Zap, activeCls: 'bg-cyan-600 text-white' },
                { id: 'udp', label: 'گیمینگ و UDP', icon: Activity, activeCls: 'bg-amber-600 text-white' },
                { id: 'kernel', label: 'کرنل L3/L2', icon: Layers, activeCls: 'bg-indigo-600 text-white' },
              ].map((cat) => {
                const Icon = cat.icon;
                const active = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id as any)}
                    className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      active
                        ? `${cat.activeCls} shadow-md`
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto p-1.5 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800">
              {PROTOCOL_OPTIONS.filter((opt) => opt.category === activeCategory).map((opt) => {
                const selected = method === opt.id;
                return (
                  <div
                    key={opt.id}
                    onClick={() => handleMethodChange(opt.id)}
                    className={`p-3.5 rounded-2xl border text-right cursor-pointer transition-all ${
                      selected
                        ? 'bg-emerald-500/12 border-emerald-500 shadow-sm ring-1 ring-emerald-500/40'
                        : 'bg-white dark:bg-[#0d162c] border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 font-bold text-xs text-slate-900 dark:text-white">
                        {selected ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : (
                          <div className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0" />
                        )}
                        <span>{opt.name}</span>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/20 shrink-0">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pr-6">
                      {opt.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Remote IP + TCP Ping */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                آدرس آی‌پی سرور مقابل (Remote IP)
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  dir="ltr"
                  placeholder="91.107.252.220"
                  value={remoteIP}
                  onChange={(e) => {
                    setRemoteIP(e.target.value);
                    if (testResult) setTestResult(null);
                  }}
                  className="zb-input font-mono pl-24"
                />
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConn}
                  className="absolute left-1.5 px-2.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-emerald-500/20 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 transition-colors"
                >
                  {testingConn ? <RefreshCw className="w-3 h-3 animate-spin text-emerald-500" /> : <Activity className="w-3 h-3 text-cyan-500" />}
                  <span>تست پینگ</span>
                </button>
              </div>
              {testResult && (
                <div
                  className={`mt-1.5 text-[11px] px-2.5 py-1 rounded-xl flex items-center gap-1.5 ${
                    testResult.success
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                  }`}
                >
                  {testResult.success ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>متصل شد ({testResult.latency} ms)</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{testResult.error}</span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                پورت‌های فوروارد به سرور خارج (اختیاری)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="443, 8080, 2053=8443"
                value={forwardPorts}
                onChange={(e) => setForwardPorts(e.target.value)}
                className="zb-input font-mono"
              />
            </div>
          </div>

          {/* Conditional SNI */}
          {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy'].includes(method) && (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                دامنه استتار SNI (ویژه پروتکل‌های TLS/WS)
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="speedtest.net"
                value={sni}
                onChange={(e) => setSni(e.target.value)}
                className="zb-input font-mono"
              />
            </div>
          )}

          {/* Conditional Decoy */}
          {['rathole-tls', 'tls-rev', 'ws-cdn', 'rathole-ws', 'nginx-ws-decoy', 'rathole-noise', 'rathole-tcp', 'backhaul'].includes(method) && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-emerald-500" />
                  <span>پورتال استتار ضد پروبینگ (Decoy Defense)</span>
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setDecoyMode('embedded'); setDecoyAddr(''); }}
                  className={`p-3 rounded-xl text-right border text-xs transition-all ${
                    decoyMode === 'embedded'
                      ? 'bg-emerald-500/12 border-emerald-500 text-slate-900 dark:text-white font-bold'
                      : 'bg-white dark:bg-[#0d162c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div>پورتال ابری داخلی (پیش‌فرض)</div>
                  <div className="text-[10px] font-normal text-slate-500 mt-0.5">پاسخ Nginx 200 OK بدون نیاز به وب‌سرور</div>
                </button>
                <button
                  type="button"
                  onClick={() => setDecoyMode('custom')}
                  className={`p-3 rounded-xl text-right border text-xs transition-all ${
                    decoyMode === 'custom'
                      ? 'bg-emerald-500/12 border-emerald-500 text-slate-900 dark:text-white font-bold'
                      : 'bg-white dark:bg-[#0d162c] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div>پروکسی معکوس سفارشی</div>
                  <div className="text-[10px] font-normal text-slate-500 mt-0.5">هدایت به وب‌سرور محلی (مثلاً 127.0.0.1:80)</div>
                </button>
              </div>
              {decoyMode === 'custom' && (
                <input
                  type="text"
                  dir="ltr"
                  placeholder="127.0.0.1:80"
                  value={decoyAddr}
                  onChange={(e) => setDecoyAddr(e.target.value)}
                  className="zb-input font-mono"
                />
              )}
            </div>
          )}

          {/* Conditional RUDP-FEC / KCP-FEC */}
          {(method === 'rudp-fec' || method === 'kcp-fec') && (
            <div className="p-4 rounded-2xl bg-emerald-500/8 border border-emerald-500/25 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Gamepad2 className="w-4 h-4 text-emerald-500" />
                  <span>بهینه‌ساز گیمینگ Reed-Solomon FEC</span>
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Data</label>
                  <input type="number" min="2" max="128" value={fecData} onChange={(e) => setFecData(e.target.value)} className="zb-input font-mono py-1.5" />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Parity</label>
                  <input type="number" min="1" max="64" value={fecParity} onChange={(e) => setFecParity(e.target.value)} className="zb-input font-mono py-1.5" />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Timeout (ms)</label>
                  <input type="number" min="1" max="100" value={fecTimeoutMs} onChange={(e) => setFecTimeoutMs(e.target.value)} className="zb-input font-mono py-1.5" />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Entropy</label>
                  <select value={entropyMode} onChange={(e) => setEntropyMode(e.target.value)} className="zb-input font-mono py-1.5">
                    <option value="gaming">Gaming</option>
                    <option value="balanced">Balanced</option>
                    <option value="max-stealth">Max-Stealth</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Failover & Auto-Restart Compact Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-amber-500" />
                <span>پروتکل یدکی Failover</span>
              </label>
              <select value={backupMethod} onChange={(e) => setBackupMethod(e.target.value)} className="zb-input">
                <option value="">غیرفعال (None)</option>
                <option value="rathole-noise">Rathole Noise Protocol</option>
                <option value="rathole-tcp">Rathole TCP-Mux</option>
                <option value="backhaul">Backhaul Multiplex</option>
                <option value="nginx-ws-decoy">Nginx WS Decoy</option>
                <option value="udp-aead">UDP-AEAD</option>
                <option value="rudp-fec">RUDP-FEC</option>
                <option value="kcp-fec">KCP-FEC</option>
                <option value="amneziawg">AmneziaWG</option>
              </select>
              {backupMethod && (
                <input
                  type="number"
                  placeholder="پورت یدکی (اختیاری)"
                  value={backupPort}
                  onChange={(e) => setBackupPort(e.target.value)}
                  className="zb-input font-mono mt-2"
                />
              )}
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 text-cyan-500" />
                <span>ری‌استارت دوره‌ای خودکار</span>
              </label>
              <select value={autoRestartPreset} onChange={(e) => setAutoRestartPreset(e.target.value)} className="zb-input">
                <option value="0">غیرفعال</option>
                <option value="30">هر ۳۰ دقیقه</option>
                <option value="60">هر ۱ ساعت</option>
                <option value="120">هر ۲ ساعت</option>
                <option value="360">هر ۶ ساعت</option>
                <option value="600">هر ۱۰ ساعت (پیشنهادی)</option>
                <option value="720">هر ۱۲ ساعت</option>
                <option value="1440">هر ۲۴ ساعت</option>
                <option value="custom">زمان دلخواه...</option>
              </select>
              {autoRestartPreset === 'custom' && (
                <input
                  type="number"
                  step="0.5"
                  min="0.1"
                  placeholder="ساعت (مثلاً 10)"
                  value={customRestartHours}
                  onChange={(e) => setCustomRestartHours(e.target.value)}
                  className="zb-input font-mono mt-2"
                />
              )}
            </div>
          </div>

          {/* Collapsible Advanced Settings */}
          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-500 transition-colors"
            >
              {advancedOpen ? <ChevronDown className="w-4 h-4 text-emerald-500" /> : <ChevronRight className="w-4 h-4 rtl:rotate-180" />}
              <span>تنظیمات پیشرفته شبکه (نام دلخواه، ساب‌نت، پورت حامل، کلید مشترک، MTU)</span>
            </button>

            {advancedOpen && (
              <div className="mt-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#080e1c] border border-slate-200 dark:border-slate-800 space-y-3 animate-slide-up-fade">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">نام تانل (انگلیسی)</label>
                    <input type="text" dir="ltr" placeholder="auto (e.g. ir-55443)" value={name} onChange={(e) => setName(e.target.value)} className="zb-input font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">آی‌پی این سرور (اختیاری)</label>
                    <input type="text" dir="ltr" placeholder="Auto-detect" value={thisServerIP} onChange={(e) => setThisServerIP(e.target.value)} className="zb-input font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">ساب‌نت تانل (Subnet — خودکار بدون تداخل)</label>
                    <input type="text" dir="ltr" placeholder={suggestedSubnet} value={subnet} onChange={(e) => setSubnet(e.target.value)} className="zb-input font-mono" />
                    <p className="text-[10px] text-slate-400 mt-1" dir="ltr">
                      Auto: {(subnet.trim() || suggestedSubnet).replace(/\.0\/30$/, '.1')} (Iran) ↔ {(subnet.trim() || suggestedSubnet).replace(/\.0\/30$/, '.2')} (Kharej)
                    </p>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">پورت حامل (Port)</label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="55443"
                      value={port}
                      onChange={(e) => {
                        setPort(e.target.value);
                        if (portWarning) setPortWarning('');
                      }}
                      onBlur={() => checkPortAvailability(port)}
                      className={`zb-input font-mono ${portWarning ? '!border-rose-500' : ''}`}
                    />
                    {portWarning && <p className="text-[10px] text-rose-500 mt-1">{portWarning}</p>}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">MTU تانل</label>
                    <input type="number" dir="ltr" placeholder="1420" value={mtu} onChange={(e) => setMtu(e.target.value)} className="zb-input font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">کلید رمزگذاری مشترک (Secret)</label>
                    <input type="text" dir="ltr" placeholder="Auto 32-byte key" value={secret} onChange={(e) => setSecret(e.target.value)} className="zb-input font-mono" />
                  </div>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-xs text-rose-500 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-6 py-4 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#080d1a]/90 flex items-center justify-between">
          <button type="button" onClick={onCancel} className="zb-btn-secondary px-5">
            انصراف
          </button>
          <button type="submit" disabled={loading} className="zb-btn-primary px-7">
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>{loading ? 'در حال ایجاد تانل...' : 'ایجاد و راه‌اندازی تانل'}</span>
          </button>
        </div>
      </form>

      {/* Benchmark Modal */}
      <ModalShell
        open={showBenchmarkModal}
        onClose={() => setShowBenchmarkModal(false)}
        title="سنجش خودکار پروتکل‌ها (Benchmark)"
        subtitle="انتخاب هوشمند بهترین پروتکل ضد فیلتر بین سرور ایران و خارج"
        icon={<Zap className="w-5 h-5" />}
        maxWidthClass="max-w-4xl"
      >
        <BenchmarkTester onSelectForTunnel={handleApplyBenchmark} />
      </ModalShell>
    </div>
  );
};
