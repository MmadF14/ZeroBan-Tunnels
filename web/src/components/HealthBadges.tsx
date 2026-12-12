import React from 'react';
import { CheckCircle2, XCircle, Cpu, Lock, Network, Globe } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface HealthBadgesProps {
  l0?: boolean;
  l1?: boolean;
  l2?: boolean;
  l3?: boolean;
  compact?: boolean;
}

export const HealthBadges: React.FC<HealthBadgesProps> = ({
  l0 = true,
  l1 = true,
  l2 = true,
  l3 = true,
  compact = false,
}) => {
  const { t } = useLanguage();

  const levels = [
    { label: 'L0', name: 'Process', desc: t.l0Desc, ok: l0, icon: Cpu },
    { label: 'L1', name: 'Carrier', desc: t.l1Desc, ok: l1, icon: Lock },
    { label: 'L2', name: 'Tunnel', desc: t.l2Desc, ok: l2, icon: Network },
    { label: 'L3', name: 'Service', desc: t.l3Desc, ok: l3, icon: Globe },
  ];

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1" dir="ltr">
        {levels.map((lvl) => (
          <span
            key={lvl.label}
            title={`${lvl.label} (${lvl.name}): ${lvl.desc}`}
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold border transition-all ${
              lvl.ok
                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                : 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25'
            }`}
          >
            {lvl.label}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
      {levels.map((lvl) => {
        const Icon = lvl.icon;
        return (
          <div
            key={lvl.label}
            title={`${lvl.label}: ${lvl.desc}`}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-mono font-semibold border transition-all ${
              lvl.ok
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 shadow-sm shadow-emerald-500/5'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
            }`}
          >
            <Icon className="w-3 h-3 opacity-80" />
            <span>{lvl.label}</span>
            {lvl.ok ? (
              <CheckCircle2 className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
            ) : (
              <XCircle className="w-3 h-3 text-rose-500 dark:text-rose-400" />
            )}
          </div>
        );
      })}
    </div>
  );
};
