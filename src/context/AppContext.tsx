import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AppNotification,
  AppSettings,
  ChromosomeRecord,
  DashboardStats,
  GenomeProject,
  NavPage,
  ProcessingJob,
  RRuntimeInfo,
} from '../../shared/types';

interface AppContextValue {
  activePage: NavPage;
  setActivePage: (page: NavPage) => void;
  projects: GenomeProject[];
  activeProject: GenomeProject | null;
  setActiveProjectId: (id: string | null) => void;
  chromosomes: ChromosomeRecord[];
  selectedGeneIds: string[];
  setSelectedGeneIds: React.Dispatch<React.SetStateAction<string[]>>;
  focusedGeneId: string | null;
  setFocusedGeneId: (geneId: string | null) => void;
  stats: DashboardStats;
  jobs: ProcessingJob[];
  runtime: RRuntimeInfo | null;
  settings: AppSettings | null;
  setColorTheme: (theme: AppSettings['colorTheme']) => Promise<void>;
  notifications: AppNotification[];
  pushNotification: (level: AppNotification['level'], title: string, message: string) => void;
  markAllNotificationsRead: () => void;
  refreshAll: () => Promise<void>;
  refreshRuntime: () => Promise<void>;
  refreshChromosomes: (projectId?: string) => Promise<void>;
}

const EMPTY_STATS: DashboardStats = {
  totalProjects: 0,
  totalFastaFiles: 0,
  totalChromosomes: 0,
  totalAnnotatedGenes: 0,
  totalTranscripts: 0,
  totalExtractedSequences: 0,
  totalCompletedJobs: 0,
  totalStorageBytes: 0,
};

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [projects, setProjects] = useState<GenomeProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [chromosomes, setChromosomes] = useState<ChromosomeRecord[]>([]);
  const [selectedGeneIds, setSelectedGeneIds] = useState<string[]>([]);
  const [focusedGeneId, setFocusedGeneId] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [runtime, setRuntime] = useState<RRuntimeInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const pushNotification = useCallback(
    (level: AppNotification['level'], title: string, message: string) => {
      const item: AppNotification = {
        id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        level,
        title,
        message,
        timestamp: new Date().toISOString(),
        read: false,
      };
      setNotifications((prev) => [item, ...prev].slice(0, 50));
    },
    []
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const refreshChromosomes = useCallback(
    async (pid?: string) => {
      const targetId = pid ?? activeProjectId;
      if (!targetId) {
        setChromosomes([]);
        return;
      }
      const list = await window.genomeXtract.listChromosomes(targetId);
      setChromosomes(list);
    },
    [activeProjectId]
  );

  const refreshRuntime = useCallback(async () => {
    const info = await window.genomeXtract.inspectRuntime();
    setRuntime(info);
  }, []);

  const setColorTheme = useCallback(async (theme: AppSettings['colorTheme']) => {
    setSettings((prev) => (prev ? { ...prev, colorTheme: theme } : prev));
    const updated = await window.genomeXtract.saveSettings({ colorTheme: theme });
    setSettings(updated);
  }, []);

  const refreshAll = useCallback(async () => {
    const [projList, dashStats, jobList, appSettings] = await Promise.all([
      window.genomeXtract.listProjects(),
      window.genomeXtract.getDashboardStats(),
      window.genomeXtract.listJobs(),
      window.genomeXtract.getSettings(),
    ]);
    setProjects(projList);
    setStats(dashStats);
    setJobs(jobList);
    setSettings(appSettings);

    if (projList.length > 0) {
      const stillExists = activeProjectId && projList.some((p) => p.id === activeProjectId);
      const nextId = stillExists ? activeProjectId : projList[0].id;
      setActiveProjectId(nextId);
      const chromList = await window.genomeXtract.listChromosomes(nextId);
      setChromosomes(chromList);
    } else {
      setActiveProjectId(null);
      setChromosomes([]);
    }
  }, [activeProjectId]);

  useEffect(() => {
    void refreshAll();
    void refreshRuntime();
  }, []);

  useEffect(() => {
    if (activeProjectId) {
      void refreshChromosomes(activeProjectId);
      setSelectedGeneIds([]);
      setFocusedGeneId(null);
    } else {
      setChromosomes([]);
    }
  }, [activeProjectId]);

  // Apply dark mode class to <html> whenever the colorTheme setting changes
  useEffect(() => {
    const theme = settings?.colorTheme ?? 'light';
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const useDark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', useDark);
      document.documentElement.style.colorScheme = useDark ? 'dark' : 'light';
    };
    apply();
    if (theme === 'system') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [settings?.colorTheme]);

  useEffect(() => {
    const unsub = window.genomeXtract.onJobUpdated((updatedJob) => {
      setJobs((prev) => {
        const idx = prev.findIndex((j) => j.id === updatedJob.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updatedJob;
          return copy;
        }
        return [updatedJob, ...prev];
      });

      if (updatedJob.status === 'completed') {
        pushNotification(
          'success',
          `Job Completed (${updatedJob.jobType.replace(/_/g, ' ')})`,
          updatedJob.progressMessage || 'Processing completed successfully.'
        );
        void refreshAll();
      } else if (updatedJob.status === 'failed') {
        pushNotification(
          'error',
          `Job Failed (${updatedJob.jobType.replace(/_/g, ' ')})`,
          updatedJob.errorDetails || 'An error occurred during R execution.'
        );
      }
    });
    return () => unsub();
  }, [pushNotification, refreshAll]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return (
    <AppContext.Provider
      value={{
        activePage,
        setActivePage,
        projects,
        activeProject,
        setActiveProjectId,
        chromosomes,
        selectedGeneIds,
        setSelectedGeneIds,
        focusedGeneId,
        setFocusedGeneId,
        stats,
        jobs,
        runtime,
        settings,
        setColorTheme,
        notifications,
        pushNotification,
        markAllNotificationsRead,
        refreshAll,
        refreshRuntime,
        refreshChromosomes,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

