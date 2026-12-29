import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon: LucideIcon;
  accent?: 'green' | 'slate' | 'amber';
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  sublabel,
  icon: Icon,
  accent = 'green',
}) => {
  const iconStyles =
    accent === 'amber'
      ? 'bg-amber-50 text-amber-700 ring-amber-200'
      : accent === 'slate'
      ? 'bg-slate-100 text-slate-700 ring-slate-200'
      : 'bg-forest-50 text-forest-700 ring-forest-200';

  return (
    <div className="card flex items-start justify-between p-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-slate-500">{label}</p>
        <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
        {sublabel && <p className="mt-1 text-xs text-slate-500">{sublabel}</p>}
      </div>
      <div className={`flex h-10 w-10 items-center justify-center rounded-lg ring-1 ${iconStyles}`}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
  );
};

