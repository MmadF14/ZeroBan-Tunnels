import React, { useState } from 'react';
import {
  Server,
  ShieldCheck,
  Lock,
  Users,
  Globe,
  Layers,
  Radio,
  ChevronDown,
  ExternalLink,
  Activity
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Tunnel, TunnelHealth, Forward } from '../types';
import { HealthBadges } from './HealthBadges';
import { getCarrierMeta, TrafficDistributionBar } from './ui/VisualWidgets';

interface NodeTopologyProps {
  tunnel?: Tunnel;
  tunnels?: Tunnel[];
  healthList?: TunnelHealth[];
  forwards?: Forward[];
  onSelectTunnel?: (tunnel: Tunnel) => void;
  onCreateTunnel?: () => void;
}

export const NodeTopology: React.FC<NodeTopologyProps> = ({
  tunnel: propTunnel,
  tunnels = [],
  healthList = [],
  forwards = [],
  onSelectTunnel,
  onCreateTunnel,
}) => {
  const { t, lang } = useLanguage();
  const isFA = lang === 'fa';
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [expandedDetails, setExpandedDetails] = useState(false);

  const safeTunnels = Array.isArray(tunnels) && tunnels.length > 0 ? tunnels : propTunnel ? [propTunnel] : [];
  const safeHealthList = Array.isArray(healthList) ? healthList : [];
  const safeForwards = Array.isArray(forwards) ? forwards : [];

  const activeTunnel =
    safeTunnels.find((item) => item.id === selectedId) ||
    propTunnel ||
    safeTunnels[0] ||
    null;

  const currentHealth = activeTunnel
    ? safeHealthList.find((h) => h.tunnel_id === activeTunnel.id)
    : null;

  const activeForwards = activeTunnel
    ? safeForwards.filter((f) => f.tunnel_id === activeTunnel.id && f.enabled)
    : [];

  const multiHopTargets = activeForwards.filter((f) => !!f.target_addr);
  const carrierMeta = getCarrierMeta(activeTunnel?.method);
  const isUp = activeTunnel ? (currentHealth?.healthy ?? activeTunnel.enabled) : false;

  return (
    <div className="bento-card rounded-3xl p-5 sm:p-6 relative overflow-hidden">
      {/* Ambient Mesh Glow */}
      <div className="absolute -top-16 right-1/4 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-16 left-1/4 w-72 h-72 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header Row */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-cyan-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shrink-0">
            <Radio className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                {t.topology}
              </h3>
              {activeTunnel && (
                <span className={`text-[10px] px-2.5 py-0.5 rounded-full border font-mono font-bold ${carrierMeta.classes}`}>
                  {carrierMeta.label}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isFA
                ? 'پایش گرافیکی مسیر رمزگذاری‌شده بسته‌ها از کاربران تا اینترنت آزاد'
                : 'Live encrypted packet pipeline from inbound clients to egress destination'}
            </p>
          </div>
        </div>

        {/* Tunnel Switcher Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {safeTunnels.length > 1 && (
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full">
              {safeTunnels.map((tItem) => {
                const isSelected = activeTunnel?.id === tItem.id;
                return (
                  <button
                    key={tItem.id}
                    type="button"
                    onClick={() => setSelectedId(tItem.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tItem.name}
                  </button>
                );
              })}
            </div>
          )}

          {activeTunnel && onSelectTunnel && (
            <button
              type="button"
              onClick={() => onSelectTunnel(activeTunnel)}
              className="px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border border-emerald-500/25 text-xs font-bold flex items-center gap-1.5 transition-all"
            >
              <span>{t.details}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State if no tunnels */}
      {!activeTunnel ? (
        <div className="relative z-10 py-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto text-slate-400">
            <Activity className="w-6 h-6" />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isFA
              ? 'هنوز تانلی در سیستم ثبت نشده است. با ایجاد اولین تانل، گراف زنده مسیر فعال می‌شود.'
              : 'No tunnels configured yet. Create your first tunnel to visualize live traffic flow.'}
          </p>
          {onCreateTunnel && (
            <button type="button" onClick={onCreateTunnel} className="zb-btn-primary">
              <span>{t.newTunnel}</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 5-Stage Interactive Cyber Pipeline */}
          <div className="relative z-10 py-6">
            {/* Desktop SVG Animated Connector Line Behind Nodes */}
            <svg
              className="hidden lg:block absolute inset-x-8 top-1/2 -translate-y-1/2 w-[calc(100%-4rem)] h-12 pointer-events-none z-0"
              viewBox="0 0 1000 48"
              preserveAspectRatio="none"
            >
              <line
                x1="40"
                y1="24"
                x2="960"
                y2="24"
                stroke="currentColor"
                strokeWidth="2"
                className="text-slate-200 dark:text-slate-800"
              />
              {isUp && (
                <>
                  <line
                    x1="40"
                    y1="21"
                    x2="960"
                    y2="21"
                    stroke="#10b981"
                    strokeWidth="2.5"
                    strokeDasharray="10 14"
                    className="animate-packet-flow"
                  />
                  <line
                    x1="40"
                    y1="27"
                    x2="960"
                    y2="27"
                    stroke="#06b6d4"
                    strokeWidth="2"
                    strokeDasharray="8 16"
                    className="animate-packet-flow-rev opacity-80"
                  />
                </>
              )}
            </svg>

            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-stretch">
              {/* Stage 1: Inbound Users */}
              <div className="p-4 rounded-2xl bg-slate-50/95 dark:bg-[#0b1325]/95 border border-slate-200/90 dark:border-slate-800 flex flex-col justify-between min-h-[144px] shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-slate-400" />
                    <span>{isFA ? 'کاربران ورودی' : 'Inbound Clients'}</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                    Ingress
                  </span>
                </div>

                <div className="my-2">
                  <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100">
                    Public Edge
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {activeForwards.length > 0 ? (
                      activeForwards.slice(0, 4).map((f) => (
                        <span
                          key={f.id}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        >
                          :{f.public_port}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {isFA ? 'بدون پورت فوروارد' : 'No active forwards'}
                      </span>
                    )}
                    {activeForwards.length > 4 && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-500">
                        +{activeForwards.length - 4}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800/70">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span className="font-mono">TCP / UDP Listener</span>
                </div>
              </div>

              {/* Stage 2: Iran Node */}
              <div className="p-4 rounded-2xl bg-white dark:bg-[#0c162b] border border-emerald-500/35 shadow-sm flex flex-col justify-between min-h-[144px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-7 h-7 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                      <Server className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white">{t.iranNode}</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-bold font-mono">
                    {activeTunnel.role === 'iran' ? 'LOCAL' : 'PEER'}
                  </span>
                </div>

                <div className="my-2" dir="ltr">
                  <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-300 truncate">
                    {activeTunnel.iran_addr || '0.0.0.0'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    TUN {activeTunnel.subnet ? activeTunnel.subnet.replace(/\.0\/\d+/, '.1') : '10.88.0.1'}
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70">
                  <span>DNAT / MSS</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    MTU {activeTunnel.mtu || 1420}
                  </span>
                </div>
              </div>

              {/* Stage 3: Encrypted Anti-DPI Core */}
              <div className="p-4 rounded-2xl bg-gradient-to-b from-emerald-500/10 via-cyan-500/5 to-indigo-500/10 dark:from-emerald-500/12 dark:via-[#0f1a33] dark:to-cyan-500/12 border border-cyan-500/35 flex flex-col items-center justify-between text-center min-h-[144px] shadow-sm">
                <div className="flex items-center gap-1.5 text-xs font-mono font-extrabold text-cyan-600 dark:text-cyan-300">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{activeTunnel.method}</span>
                </div>

                {/* Animated Dual Stream Indicator */}
                <div className="w-full px-2 my-1.5 space-y-1.5" dir="ltr">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    <span>:{activeTunnel.port}</span>
                    <span>{activeTunnel.profile === 'direct' ? 'DIRECT' : 'REVERSE'}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-900/90 overflow-hidden relative p-[1px]">
                    <div
                      className={`h-full w-full rounded-full ${
                        isUp
                          ? 'bg-gradient-to-r from-emerald-400 via-cyan-400 to-indigo-400 animate-pulse'
                          : 'bg-slate-400/40'
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Anti-DPI Encrypted</span>
                </div>
              </div>

              {/* Stage 4: Kharej Node */}
              <div className="p-4 rounded-2xl bg-white dark:bg-[#0c162b] border border-cyan-500/35 shadow-sm flex flex-col justify-between min-h-[144px]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <div className="w-7 h-7 rounded-xl bg-cyan-500/15 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
                      <Server className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white">{t.kharejNode}</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 font-bold font-mono">
                    {activeTunnel.role === 'kharej' ? 'LOCAL' : 'PEER'}
                  </span>
                </div>

                <div className="my-2" dir="ltr">
                  <div className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-300 truncate">
                    {activeTunnel.active_addr || 'Policy Table 1088'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    TUN {activeTunnel.subnet ? activeTunnel.subnet.replace(/\.0\/\d+/, '.2') : '10.88.0.2'}
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70">
                  <span>Connmark</span>
                  <span className="text-cyan-600 dark:text-cyan-400 font-bold font-mono">Preserve-IP</span>
                </div>
              </div>

              {/* Stage 5: Destination / Multi-Hop */}
              <div className="p-4 rounded-2xl bg-slate-50/95 dark:bg-[#0b1325]/95 border border-slate-200/90 dark:border-slate-800 flex flex-col justify-between min-h-[144px] shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-indigo-400" />
                    <span>{isFA ? 'اینترنت آزاد' : 'Egress Target'}</span>
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 font-mono font-bold">
                    {multiHopTargets.length > 0 ? 'Multi-Hop' : 'Direct'}
                  </span>
                </div>

                <div className="my-2">
                  {multiHopTargets.length > 0 ? (
                    <div>
                      <div className="text-xs font-mono text-amber-600 dark:text-amber-300 font-bold flex items-center gap-1" dir="ltr">
                        <Layers className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="truncate">
                          {multiHopTargets[0].target_addr}:{multiHopTargets[0].target_port || multiHopTargets[0].dest_port}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {isFA ? 'رله زنجیره‌ای فعال' : 'Chained Multi-Hop Relay'}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-xs font-mono text-slate-800 dark:text-slate-100 font-bold" dir="ltr">
                        0.0.0.0/0 Upstream
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {isFA ? 'تحویل مستقیم به سرویس‌های مقصد' : 'Direct local & upstream delivery'}
                      </div>
                    </div>
                  )}
                </div>

                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-800/70">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
                  <span className="font-mono">{activeForwards.length} Active Rule(s)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Telemetry Bar */}
          <div className="relative z-10 pt-4 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <HealthBadges
                l0={currentHealth?.l0 ?? activeTunnel.enabled}
                l1={currentHealth?.l1 ?? activeTunnel.enabled}
                l2={currentHealth?.l2 ?? activeTunnel.enabled}
                l3={currentHealth?.l3 ?? activeTunnel.enabled}
                compact
              />
              <div className="w-48 hidden sm:block">
                <TrafficDistributionBar rxBytes={activeTunnel.rx_bytes} txBytes={activeTunnel.tx_bytes} compact />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setExpandedDetails(!expandedDetails)}
              className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1"
            >
              <span>
                {expandedDetails
                  ? isFA
                    ? 'بستن مشخصات فنی لایه شبکه'
                    : 'Hide technical telemetry'
                  : isFA
                  ? 'مشاهده جزئیات فنی لایه شبکه'
                  : 'Inspect technical telemetry'}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expandedDetails ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {expandedDetails && (
            <div className="mt-4 p-4 rounded-2xl bg-slate-50 dark:bg-[#090f1d] border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono animate-slide-up-fade" dir="ltr">
              <div>
                <span className="text-slate-400 text-[10px] block">TUN INTERFACE</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">zb-{activeTunnel.name}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">SUBNET CIDR</span>
                <span className="text-slate-800 dark:text-slate-200 font-bold">{activeTunnel.subnet}</span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">CAMOUFLAGE SNI</span>
                <span className="text-cyan-600 dark:text-cyan-300 font-bold truncate block">
                  {activeTunnel.sni || 'Embedded Decoy'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">FAILOVER CARRIER</span>
                <span className="text-amber-600 dark:text-amber-400 font-bold">
                  {activeTunnel.backup_method || 'Disabled'}
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
