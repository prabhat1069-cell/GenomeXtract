import React from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  FileCode2,
  Scissors,
  DatabaseZap,
  Compass,
  FileSpreadsheet,
  Search,
  GitBranch,
  Dna,
  Archive,
  Activity,
  Cpu,
  CloudUpload,
  Settings,
  BookOpen,
  TerminalSquare,
} from 'lucide-react';
import type { NavPage } from '../../../shared/types';
import { useApp } from '../../context/AppContext';

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  icon: React.FC<{ className?: string }>;
  section: string;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, section: 'Overview' },
  { id: 'projects', label: 'Genome Projects', icon: FolderKanban, section: 'Overview' },
  { id: 'rstudio', label: 'RStudio Link', icon: TerminalSquare, section: 'RStudio Integration' },
  { id: 'fasta-manager', label: 'FASTA Manager', icon: FileCode2, section: 'Genome Pipeline' },
  { id: 'chromosome-splitter', label: 'Chromosome Splitter', icon: Scissors, section: 'Genome Pipeline' },
  { id: 'genome-indexing', label: 'Genome Indexing', icon: DatabaseZap, section: 'Genome Pipeline' },
  { id: 'genome-explorer', label: 'Genome Explorer', icon: Compass, section: 'Annotations & Genes' },
  { id: 'gff3-explorer', label: 'GFF3 Explorer', icon: FileSpreadsheet, section: 'Annotations & Genes' },
  { id: 'gene-explorer', label: 'Gene Explorer', icon: Search, section: 'Annotations & Genes' },
  { id: 'gene-structure', label: 'Gene Structure Viewer', icon: GitBranch, section: 'Annotations & Genes' },
  { id: 'sequence-extraction', label: 'Sequence Extraction', icon: Dna, section: 'Extraction & Outputs' },
  { id: 'results-manager', label: 'Results Manager', icon: Archive, section: 'Extraction & Outputs' },
  { id: 'processing-jobs', label: 'Processing Jobs', icon: Activity, section: 'System & Sync' },
  { id: 'runtime-manager', label: 'Runtime Manager', icon: Cpu, section: 'System & Sync' },
  { id: 'cloud-backup', label: 'Cloud Backup', icon: CloudUpload, section: 'System & Sync' },
  { id: 'settings', label: 'Settings', icon: Settings, section: 'System & Sync' },
  { id: 'documentation', label: 'Documentation', icon: BookOpen, section: 'System & Sync' },
];

export const Sidebar: React.FC = () => {
  const { activePage, setActivePage, jobs } = useApp();
  const runningCount = jobs.filter((j) => j.status === 'running' || j.status === 'pending').length;

  const sections = [
    'Overview',
    'RStudio Integration',
    'Genome Pipeline',
    'Annotations & Genes',
    'Extraction & Outputs',
    'System & Sync',
  ];

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        <img
          src="./logo.png"
          alt="GenomeXtract Logo"
          className="h-14 w-14 shrink-0 object-contain"
        />
        <div className="min-w-0">
          <div className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">GenomeXtract</div>
          <div className="text-[11px] font-medium text-forest-700 dark:text-forest-400">Desktop Bioinformatics</div>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {sections.map((sec) => {
          const items = NAV_ITEMS.filter((i) => i.section === sec);
          return (
            <div key={sec}>
              <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {sec}
              </div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActivePage(item.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                        isActive
                          ? 'bg-forest-50 text-forest-800 ring-1 ring-forest-200 dark:bg-forest-950 dark:text-forest-300 dark:ring-forest-800'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700/60 dark:hover:text-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-forest-700 dark:text-forest-400' : 'text-slate-400 dark:text-slate-500'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'processing-jobs' && runningCount > 0 && (
                        <span className="ml-2 rounded-full bg-forest-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {runningCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        <div className="flex items-center justify-between">
          <span>Local R/Bioconductor Engine</span>
          <span className="font-mono text-slate-600 dark:text-slate-300">v1.0.0</span>
        </div>
      </div>
    </aside>
  );
};
