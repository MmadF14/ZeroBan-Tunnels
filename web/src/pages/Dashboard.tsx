import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, TunnelHealth, SystemEvent, Forward } from '../types';
import { LiveLogsViewer } from '../components/LiveLogsViewer';
import {
  Network,
  ArrowLeftRight,
  Activity,
  ShieldCheck,
  Server,
  Plus,
  Link2,
  ExternalLink,
  ChevronRight,
  Radio,
  Globe,
  Clock,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

interface DashboardProps {
  onSelectTunnel: (tunnel: Tunnel) => void;
  onNavigate: (tab: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onSelectTunnel, onNavigate }) => {
  const { t } = useLanguage();
  const [tunnels, setTunnels] = useState<Tunnel[]>([]);
  const [healthList, setHealthList] = useState<TunnelHealth[]>([]);
  const [events, setEvents] = useState<SystemEvent[]>([]);
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [selectedTunnelId, setSelectedTunnelId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [tunData, hlthData, evData, fwdData] = await Promise.all([
          api.listTunnels().catch(() => []),
          api.getHealth().catch(() => []),
          api.listEvents(15).catch(() => []),
          api.listForwards().catch(() => []),
        ]);
        const safeTuns = Array.isArray(tunData) ? tunData : [];
        setTunnels(safeTuns);
        setHealthList(Array.isArray(hlthData) ? hlthData : []);
        setEvents(Array.isArray(evData) ? evData : []);
        setForwards(Array.isArray(fwdData) ? fwdData : []);
        if (safeTuns.length > 0 && selectedTunnelId === null) {
          setSelectedTunnelId(safeTuns[0].id);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const safeTunnels = Array.isArray(tunnels) ? tunnels : [];
  const safeHealthList = Array.isArray(healthList) ? healthList : [];
  const safeEvents = Array.isArray(events) ? events : [];
  const safeForwards = Array.isArray(forwards) ? forwards : [];

  const activeCount = safeTunnels.filter((t) => t.enabled).length;
  const healthyCount = safeHealthList.filter((h) => h.healthy).length;

  const currentTunnel = safeTunnels.find((t) => t.id === selectedTunnelId) || safeTunnels[0] || null;
  const currentHealth = currentTunnel ? safeHealthList.find((h) => h.tunnel_id === currentTunnel.id) : null;
  const currentForwards = currentTunnel ? safeForwards.filter((f) => f.tunnel_id === currentTunnel.id) : [];

  const getMethodBadge = (m?: string) => {
    switch (m) {
      case 'tls-rev':
        return { name: 'TLS-Reverse (Reality)', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30' };
      case 'ws-cdn':
        return { name: 'WebSocket CDN (Cloudflare)', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' };
      case 'ss-aead':
        return { name: 'Shadowsocks 2022 AEAD', color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' };
      case 'rathole':
        return { name: 'Rathole Multiplexer', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
      case 'udp-aead':
      default:
        return { name: 'UDP-AEAD (Anti-DPI)', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
    }
  };

  const badge = getMethodBadge(currentTunnel?.method);

  return (
    <div className="space-y-6">
      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Active Tunnels */}
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-sm dark:shadow-lg transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.activeTunnels}</p>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {activeCount} <span className="text-sm font-normal text-slate-400 dark:text-slate-500">/ {safeTunnels.length}</span>
            </h3>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shadow-inner">
            <Network className="w-6 h-6" />
          </div>
        </div>

        {/* Healthy Tunnels */}
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-sm dark:shadow-lg transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.healthyTunnels}</p>
            <h3 className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              {healthyCount} <span className="text-sm font-normal text-slate-400 dark:text-slate-500">سالم</span>
            </h3>
          </div>
          <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-500 dark:text-cyan-400 shadow-inner">
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>

        {/* Forwards */}
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-sm dark:shadow-lg transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.forwards}</p>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {safeForwards.length} <span className="text-sm font-normal text-slate-400 dark:text-slate-500">رول فعال</span>
            </h3>
          </div>
          <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-500 dark:text-indigo-400 shadow-inner">
            <ArrowLeftRight className="w-6 h-6" />
          </div>
        </div>

        {/* System Status */}
        <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between shadow-sm dark:shadow-lg transition-colors">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.systemStatus}</p>
            <h3 className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{t.operational}</h3>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shadow-inner">
            <Activity className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Tunnel Connection Pipeline / Route Status (Clean & Clear) */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm dark:shadow-xl space-y-5 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400">
              <Radio className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span>مسیر ارتباطی تانل (Tunnel Pipeline)</span>
                {currentTunnel && (
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-full border font-mono font-semibold ${badge.color}`}>
                    {badge.name}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                نمای شماتیک و وضعیت اتصال رمزنگاری‌شده بین سرور ایران و سرور خارج
              </p>
            </div>
          </div>

          {/* If multiple tunnels, switcher pills */}
          {safeTunnels.length > 1 && (
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              {safeTunnels.map((tItem) => (
                <button
                  key={tItem.id}
                  onClick={() => setSelectedTunnelId(tItem.id)}
                  className={`px-3 py-1 text-xs rounded-lg font-mono transition-colors ${
                    selectedTunnelId === tItem.id
                      ? 'bg-emerald-600 text-white font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tItem.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Visual Route Pipeline */}
        {currentTunnel ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center pt-1">
            {/* Iran Node */}
            <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <Server className="w-4 h-4" />
                  <span>سرور ایران (ورودی)</span>
                </span>
                <span className="text-[10px] px-2 py-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-full border border-emerald-500/20">
                  {currentTunnel.role === 'iran' ? 'این سرور' : 'سرور مقابل'}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-800 dark:text-slate-200">
                {currentTunnel.iran_addr || '127.0.0.1'} : {currentTunnel.port}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                ساب‌نت: <span className="font-mono text-slate-700 dark:text-slate-300">{currentTunnel.subnet}</span>
              </div>
            </div>

            {/* Encrypted Carrier Bridge */}
            <div className="flex flex-col items-center justify-center p-3 text-center space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <ArrowLeftRight className="w-4 h-4 text-emerald-500" />
                <span>حامل ضد فیلتر {currentTunnel.method}</span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-800/80 h-1.5 rounded-full overflow-hidden relative">
                <div className="bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-500 h-full w-full animate-pulse" />
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                <span>رمزنگاری ChaCha20 / Poly1305 فعال</span>
              </div>
            </div>

            {/* Kharej Node */}
            <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                  <Globe className="w-4 h-4" />
                  <span>سرور خارج (اینترنت آزاد)</span>
                </span>
                <span className="text-[10px] px-2 py-0.5 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 rounded-full border border-cyan-500/20">
                  {currentTunnel.role === 'kharej' ? 'این سرور' : 'سرور مقابل'}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-800 dark:text-slate-200">
                پورت‌های فوروارد: {currentForwards.length > 0 ? currentForwards.map((f) => f.public_port).join(', ') : 'بدون پورت فوروارد'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                MTU تانل: <span className="font-mono text-slate-700 dark:text-slate-300">{currentTunnel.mtu || 1420}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-8 space-y-3 bg-slate-50 dark:bg-slate-900/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              هنوز تانلی تعریف نشده است. می‌توانید با ساخت اولین تانل، وضعیت شبکه را مشاهده کنید.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => onNavigate('tunnels')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-lg shadow-emerald-900/20"
              >
                <Plus className="w-4 h-4" />
                <span>ورود به بخش تانل‌ها و ساخت تانل</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Quick Navigation Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div
          onClick={() => onNavigate('tunnels')}
          className="bg-white hover:bg-slate-50 dark:bg-[#0f172a] dark:hover:bg-[#131e36] border border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700 p-5 rounded-2xl cursor-pointer transition-all shadow-sm dark:shadow-lg group flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400 group-hover:scale-105 transition-transform">
              <Network className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                مدیریت تانل‌ها
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">افزودن تانل جدید یا اتصال با لینک zb://</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-500 rtl:rotate-180 transition-colors" />
        </div>

        <div
          onClick={() => onNavigate('forwards')}
          className="bg-white hover:bg-slate-50 dark:bg-[#0f172a] dark:hover:bg-[#131e36] border border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700 p-5 rounded-2xl cursor-pointer transition-all shadow-sm dark:shadow-lg group flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-500 dark:text-indigo-400 group-hover:scale-105 transition-transform">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                فوروارد پورت‌ها
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">تنظیم و هدایت ترافیک پورت‌ها به سرور خارج</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 rtl:rotate-180 transition-colors" />
        </div>

        <div
          onClick={() => onNavigate('diagnostics')}
          className="bg-white hover:bg-slate-50 dark:bg-[#0f172a] dark:hover:bg-[#131e36] border border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700 p-5 rounded-2xl cursor-pointer transition-all shadow-sm dark:shadow-lg group flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-500 dark:text-cyan-400 group-hover:scale-105 transition-transform">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                تست و عیب‌یابی
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">ردیابی مسیر، پینگ، تست PMTU و فیلترینگ</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-500 rtl:rotate-180 transition-colors" />
        </div>
      </div>

      {/* System Live Logs and Events */}
      <LiveLogsViewer />
    </div>
  );
};
