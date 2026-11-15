import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, Forward, TunnelHealth } from '../types';
import { HealthBadges } from '../components/HealthBadges';
import { ArrowLeft, Copy, Check, Link2, Trash2, Shield, Activity, RefreshCw } from 'lucide-react';

interface TunnelDetailProps {
  tunnel: Tunnel;
  onBack: () => void;
  onRefresh: () => void;
}

export const TunnelDetail: React.FC<TunnelDetailProps> = ({ tunnel, onBack, onRefresh }) => {
  const { t } = useLanguage();
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [health, setHealth] = useState<TunnelHealth | null>(null);
  const [pairLink, setPairLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [fwds, hlths] = await Promise.all([
          api.listForwards(tunnel.id).catch(() => []),
          api.getHealth().catch(() => []),
        ]);
        setForwards(Array.isArray(fwds) ? fwds : []);
        const safeHlths = Array.isArray(hlths) ? hlths : [];
        const match = safeHlths.find((h) => h.tunnel_id === tunnel.id);
        if (match) setHealth(match);
      } catch (err) {
        console.error(err);
      }
    };
    load();
  }, [tunnel.id]);

  const handleGetPairLink = async () => {
    try {
      const res = await api.getPairLink(tunnel.id);
      setPairLink(res.link);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(pairLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDelete = async () => {
    if (!confirm(`آیا از حذف تانل ${tunnel.name} اطمینان دارید؟`)) return;
    setDeleting(true);
    try {
      await api.deleteTunnel(tunnel.id);
      onRefresh();
      onBack();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top action bar */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-dark-card border border-dark-border text-slate-300 hover:text-white text-xs transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>بازگشت به لیست</span>
        </button>

        <div className="flex items-center gap-3">
          <button
            onClick={handleGetPairLink}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/20 text-xs font-semibold transition-colors"
          >
            <Link2 className="w-4 h-4" />
            <span>دریافت لینک اتصال (Pair)</span>
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>حذف تانل</span>
          </button>
        </div>
      </div>

      {/* Pairing Link Banner if generated */}
      {pairLink && (
        <div className="p-4 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 space-y-2">
          <p className="text-xs text-cyan-300 font-medium">
            لینک اتصال برای وارد کردن در سرور مقابل:
          </p>
          <div className="flex items-center gap-2 bg-dark-bg/80 p-2.5 rounded-xl border border-dark-border">
            <input
              type="text"
              readOnly
              value={pairLink}
              className="bg-transparent flex-1 font-mono text-xs text-slate-200 outline-none select-all"
            />
            <button
              onClick={handleCopy}
              className="px-3 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? t.copied : t.copyLink}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Info Card */}
      <div className="glass-panel p-6 rounded-2xl space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-dark-border">
          <div>
            <h2 className="text-xl font-bold text-slate-100 flex items-center gap-3">
              <span>{tunnel.name}</span>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-mono uppercase font-semibold ${
                tunnel.role === 'iran' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' : 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30'
              }`}>
                {tunnel.role}
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">اینترفیس: zb-{tunnel.name}</p>
          </div>

          <HealthBadges
            l0={health?.l0 ?? tunnel.enabled}
            l1={health?.l1 ?? tunnel.enabled}
            l2={health?.l2 ?? tunnel.enabled}
            l3={health?.l3 ?? tunnel.enabled}
          />
        </div>

        {/* Configuration grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-dark-surface border border-dark-border">
            <span className="text-slate-400 block mb-1">{t.method}</span>
            <span className="font-mono text-slate-200 font-semibold">{tunnel.method}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-dark-surface border border-dark-border">
            <span className="text-slate-400 block mb-1">{t.subnet}</span>
            <span className="font-mono text-slate-200 font-semibold">{tunnel.subnet}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-dark-surface border border-dark-border">
            <span className="text-slate-400 block mb-1">{t.port}</span>
            <span className="font-mono text-slate-200 font-semibold">{tunnel.port}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-dark-surface border border-dark-border">
            <span className="text-slate-400 block mb-1">{t.mtu}</span>
            <span className="font-mono text-slate-200 font-semibold">{tunnel.mtu}</span>
          </div>
        </div>
      </div>

      {/* Forwards on this Tunnel */}
      <div className="glass-panel p-6 rounded-2xl">
        <h3 className="text-base font-bold text-slate-100 mb-4">{t.forwards} این تانل</h3>
        {forwards.length === 0 ? (
          <p className="text-sm text-slate-400 py-3">فوروارد پورتی روی این تانل تعریف نشده است.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-dark-border text-slate-400">
                  <th className="pb-3 px-3">{t.publicPort}</th>
                  <th className="pb-3 px-3">{t.destPort}</th>
                  <th className="pb-3 px-3">{t.protocol}</th>
                  <th className="pb-3 px-3">{t.mode}</th>
                  <th className="pb-3 px-3">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-border/40 font-mono">
                {forwards.map((f) => (
                  <tr key={f.id} className="text-slate-200">
                    <td className="py-2.5 px-3 font-semibold">{f.public_port}</td>
                    <td className="py-2.5 px-3">{f.dest_port}</td>
                    <td className="py-2.5 px-3 uppercase text-slate-400">{f.proto}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[11px] ${
                        f.mode === 'preserve-ip' ? 'bg-indigo-500/10 text-indigo-400' : 'bg-emerald-500/10 text-emerald-400'
                      }`}>
                        {f.mode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-emerald-400">فعال</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
