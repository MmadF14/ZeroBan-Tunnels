import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../api/client';
import { Tunnel, TunnelHealth, SystemEvent, Forward } from '../types';
import { NodeTopology } from '../components/NodeTopology';
import { LiveLogsViewer } from '../components/LiveLogsViewer';
import { HealthBadges } from '../components/HealthBadges';
import { Network, ArrowLeftRight, Activity, Clock, ShieldCheck, ChevronRight } from 'lucide-react';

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
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [tunData, hlthData, evData, fwdData] = await Promise.all([
          api.listTunnels().catch(() => []),
          api.getHealth().catch(() => []),
          api.listEvents(10).catch(() => []),
          api.listForwards().catch(() => []),
        ]);
        setTunnels(Array.isArray(tunData) ? tunData : []);
        setHealthList(Array.isArray(hlthData) ? hlthData : []);
        setEvents(Array.isArray(evData) ? evData : []);
        setForwards(Array.isArray(fwdData) ? fwdData : []);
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

  return (
    <div className="space-y-6">
      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-2xl flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">{t.activeTunnels}</p>
            <h3 className="text-2xl font-bold text-slate-100 mt-1">{activeCount} / {safeTunnels.length}</h3>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <Network className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">{t.healthyTunnels}</p>
            <h3 className="text-2xl font-bold text-emerald-400 mt-1">
              {safeHealthList.filter((h) => h.healthy).length} OK
            </h3>
          </div>
          <div className="w-11 h-11 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">{t.forwards}</p>
            <h3 className="text-2xl font-bold text-slate-100 mt-1">Preserve-IP</h3>
          </div>
          <div className="w-11 h-11 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">{t.systemStatus}</p>
            <h3 className="text-2xl font-bold text-emerald-400 mt-1">{t.operational}</h3>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <Activity className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Visual Interactive Node Topology Map */}
      <NodeTopology
        tunnels={safeTunnels}
        healthList={safeHealthList}
        forwards={safeForwards}
        onSelectTunnel={onSelectTunnel}
      />

      {/* Tunnels List */}
      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-100">{t.tunnels}</h3>
          <button
            onClick={() => onNavigate('new-tunnel')}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition-colors"
          >
            + {t.newTunnel}
          </button>
        </div>

        {safeTunnels.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-sm">
            هیچ تانلی تعریف نشده است. برای شروع یک تانل جدید بسازید یا لینک zb:// را وارد کنید.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-dark-border text-slate-400 text-xs">
                  <th className="pb-3 px-3">{t.tunnelName}</th>
                  <th className="pb-3 px-3">{t.role}</th>
                  <th className="pb-3 px-3">{t.method}</th>
                  <th className="pb-3 px-3">{t.port}</th>
                  <th className="pb-3 px-3">{t.healthyTunnels}</th>
                  <th className="pb-3 px-3 text-left">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-border/40">
                {safeTunnels.map((tun) => {
                  const hlth = safeHealthList.find((h) => h.tunnel_id === tun.id);
                  return (
                    <tr
                      key={tun.id}
                      onClick={() => onSelectTunnel(tun)}
                      className="hover:bg-dark-card/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-3 font-semibold text-slate-200">
                        {tun.name}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded text-xs font-mono font-medium ${
                          tun.role === 'iran' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-cyan-500/10 text-cyan-400'
                        }`}>
                          {tun.role}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-300 font-mono text-xs">
                        {tun.method}
                      </td>
                      <td className="py-3 px-3 text-slate-300 font-mono text-xs">
                        {tun.port}
                      </td>
                      <td className="py-3 px-3">
                        <HealthBadges
                          l0={hlth?.l0 ?? tun.enabled}
                          l1={hlth?.l1 ?? tun.enabled}
                          l2={hlth?.l2 ?? tun.enabled}
                          l3={hlth?.l3 ?? tun.enabled}
                        />
                      </td>
                      <td className="py-3 px-3 text-left">
                        <ChevronRight className="w-4 h-4 text-slate-400 inline" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Events Timeline */}
      <div className="glass-panel p-6 rounded-2xl">
        <h3 className="text-base font-bold text-slate-100 mb-4 flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-400" />
          <span>رویدادهای اخیر سیستم</span>
        </h3>
        {safeEvents.length === 0 ? (
          <p className="text-sm text-slate-400 py-4">رویدادی ثبت نشده است.</p>
        ) : (
          <div className="space-y-3">
            {safeEvents.map((ev) => (
              <div
                key={ev.id}
                className="p-3 rounded-xl bg-dark-surface/60 border border-dark-border text-xs flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                    ev.level === 'warn' ? 'bg-amber-500/10 text-amber-400' :
                    ev.level === 'error' ? 'bg-rose-500/10 text-rose-400' :
                    'bg-slate-500/10 text-slate-300'
                  }`}>
                    {ev.kind}
                  </span>
                  <span className="text-slate-200">{ev.message}</span>
                </div>
                <span className="text-slate-400 font-mono text-[11px]">
                  {new Date(ev.at).toLocaleTimeString('fa-IR')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Real-time System Logs Streaming */}
      <LiveLogsViewer />
    </div>
  );
};
