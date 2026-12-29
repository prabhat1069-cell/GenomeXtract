import React, { useState } from 'react';
import {
  Cpu,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Wrench,
  ArrowLeftRight,
  FolderSearch,
  Loader2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const RuntimeManagerPage: React.FC = () => {
  const { runtime, refreshRuntime, pushNotification } = useApp();
  const [working, setWorking] = useState(false);
  const [localRepoPath, setLocalRepoPath] = useState('');

  const handleRefresh = async () => {
    setWorking(true);
    try {
      await refreshRuntime();
    } finally {
      setWorking(false);
    }
  };

  const handleSwitchMode = async (mode: 'existing' | 'managed') => {
    setWorking(true);
    try {
      await window.genomeXtract.switchRuntimeMode(mode);
      await refreshRuntime();
      pushNotification(
        'info',
        'Runtime Mode Switched',
        `Switched explicitly to ${mode === 'managed' ? 'Managed Isolated Library' : 'Existing System R'} mode.`
      );
    } catch (err) {
      pushNotification('error', 'Switch Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(false);
    }
  };

  const handlePickCustomR = async () => {
    const exe = await window.genomeXtract.selectExecutable();
    if (!exe) return;
    setWorking(true);
    try {
      await window.genomeXtract.switchRuntimeMode(runtime?.mode || 'existing', exe);
      await refreshRuntime();
      pushNotification('success', 'R Executable Selected', exe);
    } finally {
      setWorking(false);
    }
  };

  const handleRepairOrInstall = async () => {
    if (!runtime) return;
    setWorking(true);
    try {
      const missingPkgs = runtime.packages.filter((p) => !p.installed).map((p) => p.name);
      await window.genomeXtract.installBioconductorDependencies({
        targetLibDir: runtime.managedLibraryPath,
        packages: missingPkgs.length > 0 ? missingPkgs : undefined,
        localRepo: localRepoPath.trim() || null,
      });
      await refreshRuntime();
      pushNotification(
        'success',
        'Bioconductor Dependencies Installed',
        `Packages installed into isolated GenomeXtract library (${runtime.managedLibraryPath}).`
      );
    } catch (err) {
      pushNotification('error', 'Installation Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">R & Bioconductor Runtime Manager</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Supports existing Windows R installations (Mode A) and an isolated managed library environment (Mode B). Never modifies system R silently.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button disabled={working} onClick={() => void handleRefresh()} className="btn-secondary">
            <RefreshCw className={`h-4 w-4 ${working ? 'animate-spin' : ''}`} /> Re-detect Runtime
          </button>
          <button disabled={working} onClick={() => void handlePickCustomR()} className="btn-secondary">
            <FolderSearch className="h-4 w-4" /> Browse Rscript.exe
          </button>
          <button
            disabled={working || !runtime}
            onClick={() =>
              void handleSwitchMode(runtime?.mode === 'managed' ? 'existing' : 'managed')
            }
            className="btn-secondary"
          >
            <ArrowLeftRight className="h-4 w-4" /> Switch to{' '}
            {runtime?.mode === 'managed' ? 'Existing R' : 'Managed Library'}
          </button>
          <button
            disabled={working || !runtime?.detected}
            onClick={() => void handleRepairOrInstall()}
            className="btn-primary"
          >
            {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
            Install / Repair in Managed Library
          </button>
        </div>
      </div>

      {runtime && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card p-4">
              <div className="text-xs font-medium text-slate-500">Runtime Status</div>
              <div className="mt-1.5 flex items-center gap-2 text-base font-bold text-slate-900">
                {runtime.status === 'ready' ? (
                  <CheckCircle2 className="h-5 w-5 text-forest-700" />
                ) : runtime.status === 'not_found' ? (
                  <XCircle className="h-5 w-5 text-rose-600" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                )}
                <span className="capitalize">{runtime.status.replace(/_/g, ' ')}</span>
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs font-medium text-slate-500">Detected R Version</div>
              <div className="mt-1.5 font-mono text-base font-bold text-slate-900">
                {runtime.rVersion || 'Not Found'}
              </div>
              <div className="text-xs text-slate-500">
                Bioconductor: {runtime.biocVersion || 'Not installed'}
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs font-medium text-slate-500">Active Mode</div>
              <div className="mt-1.5 text-base font-bold capitalize text-slate-900">
                {runtime.mode === 'managed' ? 'Mode B: Managed Library' : 'Mode A: Existing R'}
              </div>
              <div className="text-xs text-slate-500">
                Explicit user-controlled switching
              </div>
            </div>

            <div className="card p-4">
              <div className="text-xs font-medium text-slate-500">Packages</div>
              <div className="mt-1.5 text-base font-bold text-forest-700">
                {runtime.installedCount} Installed / {runtime.missingCount} Missing
              </div>
            </div>
          </div>

          <div className="card p-5 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <span className="font-semibold text-slate-700">Rscript Executable Path:</span>
                <div className="mt-0.5 rounded bg-slate-50 p-2 font-mono text-slate-700">
                  {runtime.rExecutablePath || 'No Rscript.exe found on Windows'}
                </div>
              </div>
              <div>
                <span className="font-semibold text-slate-700">Isolated Managed Library Path:</span>
                <div className="mt-0.5 rounded bg-slate-50 p-2 font-mono text-slate-700">
                  {runtime.managedLibraryPath}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Optional Offline CRAN / Bioconductor MiniCRAN Local Repository Path
              </label>
              <div className="flex gap-2">
                <input
                  value={localRepoPath}
                  onChange={(e) => setLocalRepoPath(e.target.value)}
                  placeholder="Leave blank for online CRAN/Bioconductor, or specify local mirror folder for offline labs"
                  className="input-field text-xs"
                />
                <button
                  onClick={async () => {
                    const dir = await window.genomeXtract.selectDirectory('Select Local Offline R Package Repository');
                    if (dir) setLocalRepoPath(dir);
                  }}
                  className="btn-secondary text-xs"
                >
                  Browse
                </button>
              </div>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-900">
              Required & Optional Bioconductor / CRAN Packages
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Package</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Importance</th>
                  <th className="px-4 py-2.5">Min Version</th>
                  <th className="px-4 py-2.5">Installed Version</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Library Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runtime.packages.map((p) => (
                  <tr key={p.name} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{p.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{p.source}</td>
                    <td className="px-4 py-2.5">{p.required ? 'Required' : 'Optional'}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{p.minVersion}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800">{p.version || '—'}</td>
                    <td className="px-4 py-2.5">
                      {p.installed && p.compatible ? (
                        <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-medium text-forest-800">
                          Ready
                        </span>
                      ) : p.installed ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Update Recommended
                        </span>
                      ) : (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                          Missing
                        </span>
                      )}
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {p.location || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

