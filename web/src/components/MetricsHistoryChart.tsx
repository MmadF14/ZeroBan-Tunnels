import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { Activity, RefreshCw } from 'lucide-react';

interface MetricPoint {
  at: string;
  rx_bytes: number;
  tx_bytes: number;
  rtt_ms: number;
  loss_pct: number;
  up: boolean;
}

interface Props {
  tunnelId: number;
  isFa?: boolean;
}

const RANGES = [
  { label: '1h', hours: 1 },
  { label: '6h', hours: 6 },
  { label: '24h', hours: 24 },
  { label: '7d', hours: 168 },
];

function formatBytes(b: number): string {
  if (!b || b < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = b;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export const MetricsHistoryChart: React.FC<Props> = ({ tunnelId, isFa = false }) => {
  const [hours, setHours] = useState(24);
  const [points, setPoints] = useState<MetricPoint[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async (h: number) => {
    setLoading(true);
    try {
      const data = await api.getTunnelMetrics(tunnelId, h);
      setPoints(data);
    } catch {
      setPoints([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(hours);
  }, [tunnelId, hours]);

  const { rxDeltas, txDeltas, maxDelta, uptimePct } = useMemo(() => {
    if (points.length < 2) {
      const upCount = points.filter((p) => p.up).length;
      return {
        rxDeltas: [] as number[],
        txDeltas: [] as number[],
        maxDelta: 1,
        uptimePct: points.length ? (upCount / points.length) * 100 : 100,
      };
    }
    const rx: number[] = [];
    const tx: number[] = [];
    let maxD = 1;
    let upCount = 0;
    for (let i = 0; i < points.length; i++) {
      if (points[i].up) upCount++;
      if (i > 0) {
        const dRx = Math.max(0, points[i].rx_bytes - points[i - 1].rx_bytes);
        const dTx = Math.max(0, points[i].tx_bytes - points[i - 1].tx_bytes);
        rx.push(dRx);
        tx.push(dTx);
        if (dRx > maxD) maxD = dRx;
        if (dTx > maxD) maxD = dTx;
      }
    }
    return {
      rxDeltas: rx,
      txDeltas: tx,
      maxDelta: maxD,
      uptimePct: (upCount / points.length) * 100,
    };
  }, [points]);

  const buildPath = (vals: number[], w: number, h: number) => {
    if (vals.length === 0) return '';
    return vals
      .map((v, idx) => {
        const x = vals.length === 1 ? w : (idx / (vals.length - 1)) * w;
        const y = h - (v / maxDelta) * (h - 8) - 4;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const w = 600;
  const h = 140;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-500" />
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {isFa ? 'تاریخچه ترافیک و پایداری' : 'Historical Traffic & Uptime'}
          </h3>
          <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium">
            {uptimePct.toFixed(1)}% {isFa ? 'آپتایم' : 'Uptime'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {RANGES.map((r) => (
            <button
              key={r.hours}
              onClick={() => setHours(r.hours)}
              className={`px-2 py-1 text-xs rounded-md transition ${
                hours === r.hours
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            onClick={() => load(hours)}
            className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            title={isFa ? 'بروزرسانی' : 'Refresh'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {rxDeltas.length === 0 ? (
        <div className="h-[140px] flex items-center justify-center text-xs text-slate-500">
          {isFa
            ? 'هنوز نمونه تاریخی کافی ثبت نشده است (نمونه‌برداری هر ۱ دقیقه انجام می‌شود).'
            : 'Not enough historical samples yet (recorded every 1 minute).'}
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[140px] overflow-visible">
            <path d={buildPath(rxDeltas, w, h)} fill="none" stroke="#10b981" strokeWidth="2" />
            <path d={buildPath(txDeltas, w, h)} fill="none" stroke="#3b82f6" strokeWidth="2" />
          </svg>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" />
                RX ({isFa ? 'دریافت' : 'Down'})
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-blue-500 inline-block" />
                TX ({isFa ? 'ارسال' : 'Up'})
              </span>
            </div>
            <span>
              {isFa ? 'اوج بازه:' : 'Peak interval:'} {formatBytes(maxDelta)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
