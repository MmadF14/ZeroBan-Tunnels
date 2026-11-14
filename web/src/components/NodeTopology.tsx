import React from 'react';
import { Server, ShieldCheck, Zap, Lock, ArrowLeftRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { Tunnel } from '../types';

interface NodeTopologyProps {
  tunnel?: Tunnel;
}

export const NodeTopology: React.FC<NodeTopologyProps> = ({ tunnel }) => {
  const { t } = useLanguage();

  return (
    <div className="glass-panel p-6 rounded-2xl relative overflow-hidden">
      {/* Background glow effects */}
      <div className="absolute top-0 right-1/4 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute bottom-0 left-1/4 w-48 h-48 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none"></div>

      <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
        {/* Iran Node Card */}
        <div className="flex-1 w-full p-4 rounded-xl bg-dark-surface/80 border border-dark-border flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-semibold">
                {t.iranNode}
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                {tunnel ? tunnel.iran_addr : '192.168.x.x'}
              </span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-200">
              {tunnel ? '10.88.x.1' : '10.88.1.1'}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              DNAT / MSS Clamping
            </div>
          </div>
        </div>

        {/* Middle Tunnel Channel */}
        <div className="flex flex-col items-center justify-center px-4 py-2">
          <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 mb-1">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>{tunnel?.method || 'udp-aead'}</span>
          </div>

          <div className="flex items-center gap-2 w-36 sm:w-48 my-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            <div className="flex-1 h-0.5 bg-gradient-to-r from-emerald-500 via-cyan-400 to-emerald-500 rounded relative"></div>
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
          </div>

          <span className="text-[11px] text-slate-400 font-medium">
            AEAD • Anti-DPI Obfuscated
          </span>
        </div>

        {/* Kharej Node Card */}
        <div className="flex-1 w-full p-4 rounded-xl bg-dark-surface/80 border border-dark-border flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-400 font-semibold">
                {t.kharejNode}
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                Port {tunnel ? tunnel.port : '55443'}
              </span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-200">
              {tunnel ? '10.88.x.2' : '10.88.1.2'}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Preserve-IP • Table 1088
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
