import React from 'react';
import { X } from 'lucide-react';
import { formatBytes } from '../../utils/format';

/* -------------------- Sparkline SVG Area Chart -------------------- */
interface SparklineChartProps {
  data: number[];
  color?: 'emerald' | 'cyan' | 'indigo' | 'amber' | 'rose';
  height?: number;
  width?: number;
}

const COLOR_MAP = {
  emerald: { stroke: '#10b981', stopTop: 'rgba(16, 185, 129, 0.35)', stopBot: 'rgba(16, 185, 129, 0.0)' },
  cyan: { stroke: '#06b6d4', stopTop: 'rgba(6, 182, 212, 0.35)', stopBot: 'rgba(6, 182, 212, 0.0)' },
  indigo: { stroke: '#6366f1', stopTop: 'rgba(99, 102, 241, 0.35)', stopBot: 'rgba(99, 102, 241, 0.0)' },
  amber: { stroke: '#f59e0b', stopTop: 'rgba(245, 158, 11, 0.35)', stopBot: 'rgba(245, 158, 11, 0.0)' },
  rose: { stroke: '#f43f5e', stopTop: 'rgba(244, 63, 94, 0.35)', stopBot: 'rgba(244, 63, 94, 0.0)' },
};

export const SparklineChart: React.FC<SparklineChartProps> = ({
  data,
  color = 'emerald',
  height = 38,
  width = 110,
}) => {
  const safe = data.length >= 2 ? data : [10, 20, 18, 28, 26, 35];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const range = max - min || 1;
  const pad = 4;

  const pts = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * (width - pad * 2) + pad;
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return { x, y };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${height} L ${pts[0].x.toFixed(1)} ${height} Z`;
  const last = pts[pts.length - 1];
  const palette = COLOR_MAP[color];
  const gradId = `spark-${color}-${safe.length}`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible shrink-0">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.stopTop} />
          <stop offset="100%" stopColor={palette.stopBot} />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={palette.stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="3" fill={palette.stroke} />
      <circle cx={last.x} cy={last.y} r="6" fill={palette.stroke} opacity="0.25" className="animate-ping" />
    </svg>
  );
};

/* -------------------- Radial Circular Progress Gauge -------------------- */
interface RadialGaugeProps {
  value: number; // 0..100
  size?: number;
  strokeWidth?: number;
  color?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'indigo';
  label?: string;
  sublabel?: string;
}

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  size = 96,
  strokeWidth = 8,
  color = 'emerald',
  label,
  sublabel,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const palette = COLOR_MAP[color];

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200 dark:text-slate-800/90"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={palette.stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-700 ease-out"
          style={{ filter: `drop-shadow(0 0 6px ${palette.stopTop})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono font-extrabold text-sm text-slate-900 dark:text-slate-100 leading-none">
          {label ?? `${Math.round(clamped)}%`}
        </span>
        {sublabel && (
          <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">{sublabel}</span>
        )}
      </div>
    </div>
  );
};

/* -------------------- Dual RX / TX Traffic Distribution Bar -------------------- */
interface TrafficDistributionBarProps {
  rxBytes?: number;
  txBytes?: number;
  compact?: boolean;
}

export const TrafficDistributionBar: React.FC<TrafficDistributionBarProps> = ({
  rxBytes = 0,
  txBytes = 0,
  compact = false,
}) => {
  const total = (rxBytes || 0) + (txBytes || 0);
  const rxPct = total > 0 ? Math.max(8, Math.min(92, Math.round(((rxBytes || 0) / total) * 100))) : 50;
  const txPct = 100 - rxPct;

  return (
    <div className="space-y-1.5" dir="ltr">
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>RX {formatBytes(rxBytes)}</span>
        </span>
        {!compact && total > 0 && (
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Total: {formatBytes(total)}
          </span>
        )}
        <span className="flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 font-semibold">
          <span>TX {formatBytes(txBytes)}</span>
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800/90 overflow-hidden flex gap-0.5">
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
          style={{ width: total > 0 ? `${rxPct}%` : '50%', opacity: total > 0 ? 1 : 0.25 }}
        />
        <div
          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 transition-all duration-500"
          style={{ width: total > 0 ? `${txPct}%` : '50%', opacity: total > 0 ? 1 : 0.25 }}
        />
      </div>
    </div>
  );
};

/* -------------------- Modern iOS/Linear Style Switch Toggle -------------------- */
interface SwitchToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  color?: 'emerald' | 'cyan';
  size?: 'sm' | 'md';
}

export const SwitchToggle: React.FC<SwitchToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  color = 'emerald',
  size = 'md',
}) => {
  const activeBg = color === 'cyan' ? 'bg-cyan-500' : 'bg-emerald-500';
  const dims = size === 'sm' ? 'w-9 h-5' : 'w-11 h-6';
  const knobDims = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const translate = size === 'sm' ? (checked ? 'translate-x-4' : 'translate-x-0.5') : (checked ? 'translate-x-5' : 'translate-x-1');

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      dir="ltr"
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex items-center rounded-full transition-colors duration-200 focus:outline-none disabled:opacity-50 shrink-0 ${dims} ${
        checked ? `${activeBg} shadow-inner` : 'bg-slate-300 dark:bg-slate-700/80'
      }`}
    >
      <span
        className={`inline-block rounded-full bg-white shadow-md transform transition-transform duration-200 ${knobDims} ${translate}`}
      />
    </button>
  );
};

/* -------------------- Centralized Method Badge Helper -------------------- */
export function getCarrierMeta(method?: string): { label: string; category: string; classes: string } {
  switch (method) {
    case 'rathole-noise':
      return { label: 'Rathole Noise', category: 'Anti-DPI', classes: 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    case 'rathole-tls':
      return { label: 'Rathole Reality', category: 'Anti-DPI', classes: 'text-cyan-600 dark:text-cyan-300 bg-cyan-500/10 border-cyan-500/25' };
    case 'rathole-tcp':
      return { label: 'Rathole TCP-Mux', category: 'High-Speed', classes: 'text-sky-600 dark:text-sky-300 bg-sky-500/10 border-sky-500/25' };
    case 'rathole-ws':
      return { label: 'Rathole WS', category: 'WebSocket', classes: 'text-amber-600 dark:text-amber-300 bg-amber-500/10 border-amber-500/25' };
    case 'backhaul':
      return { label: 'Backhaul Mux', category: 'Anti-DPI', classes: 'text-teal-600 dark:text-teal-300 bg-teal-500/10 border-teal-500/25' };
    case 'nginx-ws-decoy':
      return { label: 'Nginx WS Decoy', category: 'Stealth', classes: 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    case 'tls-rev':
      return { label: 'TLS-Rev Reality', category: 'Anti-DPI', classes: 'text-cyan-600 dark:text-cyan-300 bg-cyan-500/10 border-cyan-500/25' };
    case 'ws-cdn':
      return { label: 'WS + CDN', category: 'CDN', classes: 'text-amber-600 dark:text-amber-300 bg-amber-500/10 border-amber-500/25' };
    case 'ss-aead':
      return { label: 'SS-2022 AEAD', category: 'AEAD', classes: 'text-purple-600 dark:text-purple-300 bg-purple-500/10 border-purple-500/25' };
    case 'rudp-fec':
      return { label: 'RUDP-FEC Gaming', category: 'Zero-RTT', classes: 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    case 'udp-aead':
      return { label: 'UDP-AEAD ChaCha20', category: 'Low-Ping', classes: 'text-indigo-600 dark:text-indigo-300 bg-indigo-500/10 border-indigo-500/25' };
    case 'packet':
      return { label: 'Packet Padding', category: 'Anti-DPI', classes: 'text-violet-600 dark:text-violet-300 bg-violet-500/10 border-violet-500/25' };
    case 'backpack':
      return { label: 'BackPack Stealth', category: 'Stealth', classes: 'text-fuchsia-600 dark:text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-500/25' };
    case 'amneziawg':
      return { label: 'AmneziaWG', category: 'Kernel AWG', classes: 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25' };
    case 'wireguard':
      return { label: 'WireGuard L3', category: 'Kernel', classes: 'text-sky-600 dark:text-sky-300 bg-sky-500/10 border-sky-500/25' };
    case 'vxlan':
      return { label: 'VXLAN L2', category: 'L2 Overlay', classes: 'text-orange-600 dark:text-orange-300 bg-orange-500/10 border-orange-500/25' };
    case 'gre':
    case 'fou-gre':
    case 'ip6gre':
    case '6to4-gre':
      return { label: method.toUpperCase(), category: 'L3 Tunnel', classes: 'text-violet-600 dark:text-violet-300 bg-violet-500/10 border-violet-500/25' };
    case '6to4':
    case 'sit':
    case 'ipip':
    case 'ipip6':
    case 'ip6ip6':
    case 'gue-ipip':
      return { label: method.toUpperCase(), category: 'L3 Direct', classes: 'text-blue-600 dark:text-blue-300 bg-blue-500/10 border-blue-500/25' };
    case 'xfrm-ipsec':
      return { label: 'XFRM IPsec ESP', category: 'AES-NI', classes: 'text-rose-600 dark:text-rose-300 bg-rose-500/10 border-rose-500/25' };
    case 'eoip':
    case 'gretap':
    case 'ip6gretap':
      return { label: method.toUpperCase(), category: 'L2 TAP', classes: 'text-pink-600 dark:text-pink-300 bg-pink-500/10 border-pink-500/25' };
    default:
      return { label: method || 'UDP-AEAD', category: 'Tunnel', classes: 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-500/25' };
  }
}

/* -------------------- Reusable Glass Modal Shell -------------------- */
interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-xl',
  children,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/20 dark:bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full ${maxWidthClass} my-auto bg-white dark:bg-[#0b1120] border border-slate-200/90 dark:border-slate-800/90 rounded-3xl shadow-2xl overflow-hidden animate-slide-up-fade`}
      >
        {/* Top gradient beam */}
        <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-indigo-500" />
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-3">
            {icon && (
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-cyan-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shrink-0">
                {icon}
              </div>
            )}
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">{title}</h3>
              {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};
