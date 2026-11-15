import React, { useState } from 'react';
import { Server, ShieldCheck, Zap, Lock, ArrowLeftRight, Users, Globe, CheckCircle2, AlertTriangle, Layers, Radio, ChevronRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Tunnel, TunnelHealth, Forward } from '../types';

interface NodeTopologyProps {
  tunnel?: Tunnel;
  tunnels?: Tunnel[];
  healthList?: TunnelHealth[];
  forwards?: Forward[];
  onSelectTunnel?: (tunnel: Tunnel) => void;
}

export const NodeTopology: React.FC<NodeTopologyProps> = ({
  tunnel: propTunnel,
  tunnels = [],
  healthList = [],
  forwards = [],
  onSelectTunnel,
}) => {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [expandedDetails, setExpandedDetails] = useState(false);

  // Available tunnels list (props tunnel or tunnels array)
  const safeTunnels = Array.isArray(tunnels) ? tunnels : propTunnel ? [propTunnel] : [];
  const safeHealthList = Array.isArray(healthList) ? healthList : [];
  const safeForwards = Array.isArray(forwards) ? forwards : [];

  const tunnelList = safeTunnels;
  const activeTunnel =
    tunnelList.find((t) => t.id === selectedId) ||
    propTunnel ||
    tunnelList[0] ||
    null;

  const currentHealth = activeTunnel
    ? safeHealthList.find((h) => h.tunnel_id === activeTunnel.id)
    : null;

  const activeForwards = activeTunnel
    ? safeForwards.filter((f) => f.tunnel_id === activeTunnel.id && f.enabled)
    : [];

  const multiHopTargets = activeForwards.filter((f) => !!f.target_addr);

  const getMethodBadge = (method?: string) => {
    switch (method) {
      case 'ws-cdn':
        return { label: 'WebSocket + CDN', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' };
      case 'ss-aead':
        return { label: 'Shadowsocks AEAD', color: 'text-purple-400 bg-purple-500/10 border-purple-500/20' };
      case 'rathole':
        return { label: 'Rathole Multiplex', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };
      case 'tls-rev':
        return { label: 'TLS Reverse SNI', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' };
      case 'udp-aead':
      default:
        return { label: 'UDP-AEAD Obfuscated', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20' };
    }
  };

  const methodMeta = getMethodBadge(activeTunnel?.method);

  return (
    <div className="glass-panel p-6 rounded-2xl relative overflow-hidden border border-dark-border">
      {/* Background glow effects */}
      <div className="absolute top-0 right-1/4 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/4 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-32 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Header with Title and Tunnel Selector Tabs */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-dark-border/60">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Radio className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <span>{t.topology || 'توپولوژی ترافیک تانل (Traffic Topology)'}</span>
              {activeTunnel && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-mono font-semibold ${methodMeta.color}`}>
                  {methodMeta.label}
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              جریان زنده و رمزگذاری‌شده داده بین کلاینت‌ها، سرور ایران، حامل ضد فیلتر و نود خروج
            </p>
          </div>
        </div>

        {/* Tunnel Switcher Pills */}
        {tunnelList.length > 1 && (
          <div className="flex items-center gap-1.5 p-1 bg-dark-surface/80 border border-dark-border rounded-xl">
            {tunnelList.map((tItem) => {
              const isSelected = activeTunnel?.id === tItem.id;
              return (
                <button
                  key={tItem.id}
                  onClick={() => {
                    setSelectedId(tItem.id);
                    if (onSelectTunnel) onSelectTunnel(tItem);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                    isSelected
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-dark-card'
                  }`}
                >
                  {tItem.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Interactive Diagram Pipeline */}
      <div className="relative z-10 py-6 grid grid-cols-1 lg:grid-cols-5 gap-4 items-center">
        {/* Stage 1: Clients / Users Inbound */}
        <div className="p-4 rounded-xl bg-dark-surface/90 border border-dark-border flex flex-col justify-between h-36">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400" />
              <span>کاربران / کلاینت‌ها</span>
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/40 text-slate-300 font-mono">
              Inbound
            </span>
          </div>

          <div className="my-2">
            <div className="text-xs font-mono text-slate-200 font-semibold">
              Public Internet
            </div>
            <div className="text-[11px] text-slate-400 mt-1 line-clamp-1">
              {activeForwards.length > 0
                ? `پورت‌های ورودی: ${activeForwards.map((f) => f.public_port).join(', ')}`
                : 'بدون فوروارد فعال'}
            </div>
          </div>

          <div className="text-[10px] text-slate-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            <span>TCP / UDP Ingress</span>
          </div>
        </div>

        {/* Stage 2: Iran Node */}
        <div className="p-4 rounded-xl bg-dark-surface/90 border border-emerald-500/30 shadow-lg shadow-emerald-500/5 flex flex-col justify-between h-36 relative">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-6 h-6 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                <Server className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-slate-100">{t.iranNode}</span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-semibold font-mono">
              Iran Ingress
            </span>
          </div>

          <div className="my-1.5">
            <div className="text-xs font-mono font-bold text-emerald-300">
              {activeTunnel ? activeTunnel.iran_addr : '127.0.0.1'}
            </div>
            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
              IP تانل: {activeTunnel?.subnet ? `${activeTunnel.subnet.replace(/\.0\/\d+/, '.1')}` : '10.88.0.1'}
            </div>
          </div>

          <div className="text-[10px] text-slate-400 flex items-center justify-between border-t border-dark-border/40 pt-1.5">
            <span>DNAT / MSS Clamping</span>
            <span className="font-mono text-emerald-400">MTU {activeTunnel?.mtu || 1400}</span>
          </div>
        </div>

        {/* Stage 3: Middle Encrypted Carrier Channel */}
        <div className="p-4 rounded-xl bg-dark-card/60 border border-indigo-500/20 flex flex-col items-center justify-center text-center h-36 relative overflow-hidden">
          <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400 mb-1">
            <Lock className="w-3.5 h-3.5 text-cyan-400" />
            <span>{activeTunnel?.method || 'udp-aead'}</span>
          </div>

          {/* Animated highway wave */}
          <div className="flex items-center gap-2 w-full max-w-[140px] my-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <div className="flex-1 h-1 bg-gradient-to-r from-emerald-500 via-cyan-400 to-indigo-500 rounded-full relative overflow-hidden">
              <div className="absolute inset-0 bg-white/40 animate-pulse" />
            </div>
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          </div>

          <div className="text-[11px] font-mono text-slate-300">
            Port {activeTunnel ? activeTunnel.port : '55443'}
          </div>
          <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-400" />
            <span>AEAD Anti-DPI Obfuscated</span>
          </div>
        </div>

        {/* Stage 4: Kharej Egress Node */}
        <div className="p-4 rounded-xl bg-dark-surface/90 border border-cyan-500/30 shadow-lg shadow-cyan-500/5 flex flex-col justify-between h-36">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-6 h-6 rounded-lg bg-cyan-500/10 flex items-center justify-center text-cyan-400">
                <Server className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-slate-100">{t.kharejNode}</span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400 font-semibold font-mono">
              Kharej Egress
            </span>
          </div>

          <div className="my-1.5">
            <div className="text-xs font-mono font-bold text-cyan-300">
              Table 1088 Routing
            </div>
            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
              IP تانل: {activeTunnel?.subnet ? `${activeTunnel.subnet.replace(/\.0\/\d+/, '.2')}` : '10.88.0.2'}
            </div>
          </div>

          <div className="text-[10px] text-slate-400 flex items-center justify-between border-t border-dark-border/40 pt-1.5">
            <span>Preserve-IP</span>
            <span className="text-cyan-400 font-medium">Policy Route</span>
          </div>
        </div>

        {/* Stage 5: Target Service / Multi-Hop Relay Destination */}
        <div className="p-4 rounded-xl bg-dark-surface/90 border border-dark-border flex flex-col justify-between h-36">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              <span>مقصد / اینترنت آزاد</span>
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-400 font-mono font-semibold">
              {multiHopTargets.length > 0 ? 'Multi-Hop' : 'Direct Exit'}
            </span>
          </div>

          <div className="my-2">
            {multiHopTargets.length > 0 ? (
              <div>
                <div className="text-xs font-mono text-amber-300 font-semibold flex items-center gap-1">
                  <Layers className="w-3 h-3 text-amber-400" />
                  <span>{multiHopTargets[0].target_addr}:{multiHopTargets[0].target_port || multiHopTargets[0].dest_port}</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  رله زنجیره‌ای چند مرحله‌ای (Chained)
                </div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-mono text-slate-200 font-semibold">
                  Local Services (0.0.0.0)
                </div>
                <div className="text-[10px] text-slate-400 mt-1">
                  خروج مستقیم به اینترنت بین‌الملل
                </div>
              </div>
            )}
          </div>

          <div className="text-[10px] text-slate-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
            <span>Target Forwarding</span>
          </div>
        </div>
      </div>

      {/* Expandable Technical Telemetry Footer */}
      <div className="mt-2 pt-3 border-t border-dark-border/40 flex items-center justify-between text-xs text-slate-400">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                currentHealth?.healthy ?? activeTunnel?.enabled
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-rose-400'
              }`}
            />
            <span className="text-slate-300 font-medium">
              {currentHealth?.healthy ?? activeTunnel?.enabled ? 'ارتباط پایدار و فعال' : 'قطع ارتباط یا غیرفعال'}
            </span>
          </span>

          <span className="hidden sm:inline-block font-mono text-[11px] text-slate-400">
            Method: <strong className="text-slate-200">{activeTunnel?.method || 'udp-aead'}</strong>
          </span>

          {activeTunnel?.sni && (
            <span className="hidden md:inline-block font-mono text-[11px] text-slate-400">
              SNI: <strong className="text-cyan-300">{activeTunnel.sni}</strong>
            </span>
          )}
        </div>

        <button
          onClick={() => setExpandedDetails(!expandedDetails)}
          className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium transition-colors flex items-center gap-1"
        >
          <span>{expandedDetails ? 'بستن جزئیات فنی' : 'نمایش جزئیات فنی'}</span>
          <ChevronRight className={`w-3.5 h-3.5 transition-transform ${expandedDetails ? '-rotate-90' : 'rotate-90'}`} />
        </button>
      </div>

      {/* Expanded Technical Details Drawer */}
      {expandedDetails && activeTunnel && (
        <div className="mt-4 p-4 rounded-xl bg-dark-card/80 border border-dark-border grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
          <div>
            <span className="text-slate-400 text-[10px] block">Subnet CIDR</span>
            <span className="text-slate-200 font-semibold">{activeTunnel.subnet}</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">MTU Clamping</span>
            <span className="text-slate-200 font-semibold">{activeTunnel.mtu} bytes</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">Port</span>
            <span className="text-slate-200 font-semibold">{activeTunnel.port}</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">Active Forwards</span>
            <span className="text-emerald-400 font-semibold">{activeForwards.length} rule(s)</span>
          </div>
        </div>
      )}
    </div>
  );
};
