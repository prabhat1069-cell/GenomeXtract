import React, { useState } from 'react';
import {
  Bell,
  HelpCircle,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FolderKanban,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const TitleBar: React.FC = () => {
  const {
    projects,
    activeProject,
    setActiveProjectId,
    jobs,
    runtime,
    notifications,
    markAllNotificationsRead,
    setActivePage,
  } = useApp();

  const [showNotifs, setShowNotifs] = useState(false);

  const runningJobs = jobs.filter((j) => j.status === 'running' || j.status === 'pending');
  const unreadCount = notifications.filter((n) => !n.read).length;

  const runtimeBadge = () => {
    if (!runtime) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Checking R...
        </span>
      );
    }
    if (runtime.status === 'ready') {
      return (
        <button
          onClick={() => setActivePage('runtime-manager')}
          className="inline-flex items-center gap-1.5 rounded-full bg-forest-50 px-2.5 py-1 text-xs font-medium text-forest-800 ring-1 ring-forest-200 hover:bg-forest-100"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-forest-700" />
          R {runtime.rVersion} ({runtime.mode})
        </button>
      );
    }
    if (runtime.status === 'missing_packages' || runtime.status === 'incompatible') {
      return (
        <button
          onClick={() => setActivePage('runtime-manager')}
          className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
        >
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
          R {runtime.rVersion || ''} ({runtime.missingCount} pkg missing)
        </button>
      );
    }
    return (
      <button
        onClick={() => setActivePage('runtime-manager')}
        className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100"
      >
        <XCircle className="h-3.5 w-3.5 text-rose-600" />
        R Not Configured
      </button>
    );
  };

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <FolderKanban className="h-4 w-4 text-forest-700 dark:text-forest-400" />
          <span>Active Project:</span>
        </div>
        <select
          value={activeProject?.id ?? ''}
          onChange={(e) => setActiveProjectId(e.target.value || null)}
          className="min-w-[240px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-forest-600 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          {projects.length === 0 ? (
            <option value="">No genome projects created yet</option>
          ) : (
            projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.species ? ` — ${p.species}` : ''}
                {p.assemblyVersion ? ` (${p.assemblyVersion})` : ''}
              </option>
            ))
          )}
        </select>
      </div>

      <div className="flex items-center gap-3">
        {runningJobs.length > 0 && (
          <button
            onClick={() => setActivePage('processing-jobs')}
            className="inline-flex items-center gap-2 rounded-full bg-forest-700 px-3 py-1 text-xs font-medium text-white shadow-sm hover:bg-forest-800"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {runningJobs[0].jobType.replace(/_/g, ' ')} ({Math.round(runningJobs[0].progress)}%)
            </span>
          </button>
        )}

        {runtimeBadge()}

        <div className="relative">
          <button
            onClick={() => {
              setShowNotifs((v) => !v);
              markAllNotificationsRead();
            }}
            className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            title="Notifications"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-forest-700 text-[10px] font-bold text-white">
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifs && (
            <div className="absolute right-0 top-11 z-40 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-700 dark:bg-slate-900">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Notifications</span>
                <button
                  onClick={() => setShowNotifs(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>
              <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-700">
                {notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No notifications yet.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</div>
                      <div className="mt-0.5 text-slate-600 dark:text-slate-300">{n.message}</div>
                      <div className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                        {new Date(n.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => setActivePage('documentation')}
          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
          title="Help & Documentation"
        >
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};

