import React from 'react';
import { HardDrive, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatBytes } from '../../utils/format';

export const StatusBar: React.FC = () => {
  const { activeProject, chromosomes, stats, runtime } = useApp();

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
      <div className="flex items-center gap-4">
        <span className="flex items-center gap-1.5 font-medium text-forest-800 dark:text-forest-400">
          <ShieldCheck className="h-3.5 w-3.5 text-forest-700 dark:text-forest-400" />
          Local Processing Mode
        </span>
        {activeProject ? (
          <span>
            Project: <strong className="text-slate-800 dark:text-slate-200">{activeProject.name}</strong> ({chromosomes.length} seqs)
          </span>
        ) : (
          <span>No active project selected</span>
        )}
      </div>

      <div className="flex items-center gap-4">
        <span className="flex items-center gap-1">
          <HardDrive className="h-3.5 w-3.5 text-slate-400" />
          Indexed Storage: {formatBytes(stats.totalStorageBytes)}
        </span>
        <span>
          R Engine: {runtime?.detected ? `R ${runtime.rVersion}` : 'Not detected'}
        </span>
      </div>
    </footer>
  );
};

