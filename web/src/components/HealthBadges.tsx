import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface HealthBadgesProps {
  l0?: boolean;
  l1?: boolean;
  l2?: boolean;
  l3?: boolean;
}

export const HealthBadges: React.FC<HealthBadgesProps> = ({ 
  l0 = true, 
  l1 = true, 
  l2 = true, 
  l3 = true 
}) => {
  const { t } = useLanguage();

  const levels = [
    { label: 'L0', name: 'Process', desc: t.l0Desc, ok: l0 },
    { label: 'L1', name: 'Carrier', desc: t.l1Desc, ok: l1 },
    { label: 'L2', name: 'Tunnel', desc: t.l2Desc, ok: l2 },
    { label: 'L3', name: 'Service', desc: t.l3Desc, ok: l3 },
  ];

  return (
    <div className="flex items-center gap-2">
      {levels.map((lvl) => (
        <div
          key={lvl.label}
          title={`${lvl.label}: ${lvl.desc}`}
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono font-medium border transition-colors ${
            lvl.ok
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
          }`}
        >
          {lvl.ok ? (
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          ) : (
            <XCircle className="w-3 h-3 text-rose-400" />
          )}
          <span>{lvl.label}</span>
        </div>
      ))}
    </div>
  );
};
