import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Loader2,
  RefreshCw,
  TerminalSquare,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import type {
  ExtractionHistoryItem,
  RStudioInfo,
  RStudioWorkspaceStatus,
} from '../../shared/types';

export const RStudioLinkPage: React.FC = () => {
  const { activeProject, settings, setActivePage, pushNotification } = useApp();

  const [info, setInfo] = useState<RStudioInfo | null>(null);
  const [workspace, setWorkspace] = useState<RStudioWorkspaceStatus | null>(null);
  const [extractions, setExtractions] = useState<ExtractionHistoryItem[]>([]);
  const [syncRLibrary, setSyncRLibrary] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const rstudioInfo = await window.genomeXtract.inspectRStudio();
      setInfo(rstudioInfo);

      if (activeProject) {
        const [ws, hist] = await Promise.all([
          window.genomeXtract.getRStudioWorkspaceStatus(activeProject.id),
          window.genomeXtract.listExtractionHistory(activeProject.id),
        ]);
        setWorkspace(ws);
        setExtractions(hist.slice(0, 6));
      } else {
        setWorkspace(null);
        setExtractions([]);
      }
    } catch (err) {
      pushNotification(
        'error',
        'RStudio Inspection Failed',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setLoading(false);
    }
  }, [activeProject?.id, pushNotification]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleBrowseExe = async () => {
    const selected = await window.genomeXtract.selectExecutable();
    if (!selected) return;
    setBusyAction('browse');
    try {
      const updated = await window.genomeXtract.setRStudioPath(selected);
      setInfo(updated);
      pushNotification('success', 'RStudio Linked', `Linked executable: ${selected}`);
    } catch (err) {
      pushNotification('error', 'Link Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetExe = async () => {
    setBusyAction('reset');
    try {
      const updated = await window.genomeXtract.setRStudioPath(null);
      setInfo(updated);
      pushNotification('info', 'Auto-Detect Enabled', 'Cleared custom RStudio executable path.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInitWorkspace = async (overwriteScript = false) => {
    if (!activeProject) return;
    setBusyAction('init');
    try {
      const ws = await window.genomeXtract.initRStudioWorkspace(activeProject.id, {
        syncRLibrary,
        overwriteScript,
      });
      setWorkspace(ws);
      pushNotification(
        'success',
        'RStudio Workspace Ready',
        `Generated ${ws.rprojPath} and starter R script.`
      );
    } catch (err) {
      pushNotification(
        'error',
        'Workspace Setup Failed',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenProject = async () => {
    if (!activeProject) return;
    setBusyAction('openProject');
    try {
      const ws = await window.genomeXtract.openProjectInRStudio(activeProject.id);
      setWorkspace(ws);
      pushNotification('success', 'Launched RStudio', `Opened ${ws.rprojPath} in RStudio.`);
    } catch (err) {
      pushNotification('error', 'Launch Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenScript = async (scriptPath: string) => {
    setBusyAction(`script:${scriptPath}`);
    try {
      await window.genomeXtract.openScriptInRStudio(scriptPath);
      pushNotification('success', 'Opened in RStudio', scriptPath);
    } catch (err) {
      pushNotification('error', 'Launch Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenExtraction = async (extractionId: string) => {
    if (!activeProject) return;
    setBusyAction(`ext:${extractionId}`);
    try {
      const scriptPath = await window.genomeXtract.openExtractionInRStudio(
        activeProject.id,
        extractionId
      );
      await loadAll();
      pushNotification('success', 'Opened Extraction in RStudio', scriptPath);
    } catch (err) {
      pushNotification('error', 'Launch Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            RStudio Integration
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Link RStudio Desktop with GenomeXtract to open your active genome project, FASTA/GFF3
            paths, Bioconductor libraries, and extraction outputs directly in RStudio.
          </p>
        </div>

        <button
          disabled={loading}
          onClick={() => void loadAll()}
          className="btn-secondary text-xs"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh Status
        </button>
      </div>

      {/* ── 1. RStudio Executable Link ──────────────────────────────────── */}
      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-300">
              <TerminalSquare className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                RStudio Desktop Executable
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {info?.detected ? (
                  <span className="inline-flex items-center gap-1.5 text-forest-700 dark:text-forest-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Detected {info.version ? `v${info.version}` : '(Ready)'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                    <XCircle className="h-3.5 w-3.5" />
                    Not detected automatically — browse to rstudio.exe
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              disabled={busyAction !== null}
              onClick={() => void handleBrowseExe()}
              className="btn-secondary text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Browse rstudio.exe
            </button>
            {settings?.rstudioExecutablePath && (
              <button
                disabled={busyAction !== null}
                onClick={() => void handleResetExe()}
                className="btn-secondary text-xs"
              >
                Auto-Detect
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          {info?.executablePath || 'No rstudio.exe linked yet.'}
        </div>
      </section>

      {/* ── 2. Active Project Workspace ─────────────────────────────────── */}
      {!activeProject ? (
        <EmptyState
          icon={TerminalSquare}
          title="No Active Genome Project"
          description="Select or create a genome project in Genome Projects to generate an RStudio (.Rproj) workspace and starter Bioconductor script."
          actionLabel="Open Genome Projects"
          onAction={() => setActivePage('projects')}
        />
      ) : (
        <>
          <section className="card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-700">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Project Workspace: {activeProject.name}
                </h2>
                <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {activeProject.projectDir}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  disabled={busyAction !== null}
                  onClick={() => void handleInitWorkspace(true)}
                  className="btn-secondary text-xs"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {workspace?.rprojExists ? 'Refresh Workspace & Script' : 'Generate .Rproj & Script'}
                </button>
                <button
                  disabled={!info?.detected || busyAction !== null}
                  onClick={() => void handleOpenProject()}
                  className="btn-primary text-xs"
                >
                  {busyAction === 'openProject' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                  Open Project in RStudio
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={syncRLibrary}
                onChange={(e) => setSyncRLibrary(e.target.checked)}
                className="rounded border-slate-300 text-forest-700"
              />
              Sync GenomeXtract Managed R Library (`R_LIBS_USER`) into `.Renviron` so Bioconductor
              packages are immediately available in RStudio
            </label>

            {workspace && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">.Rproj File</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {workspace.rprojExists ? 'Ready' : 'Not created yet'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Starter Script
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {workspace.starterScriptExists
                      ? 'scripts/genomextract_workspace.R'
                      : 'Not created yet'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    Library Sync (.Renviron)
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {workspace.renvironExists ? 'Configured' : 'System default'}
                  </div>
                </div>
              </div>
            )}

            {workspace && workspace.scripts.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Project R Scripts
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                  {workspace.scripts.map((sc) => (
                    <div
                      key={sc.path}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileCode2 className="h-4 w-4 shrink-0 text-forest-700 dark:text-forest-400" />
                        <span className="truncate font-mono font-medium text-slate-800 dark:text-slate-200">
                          {sc.name}
                        </span>
                      </div>
                      <button
                        disabled={!info?.detected || busyAction !== null}
                        onClick={() => void handleOpenScript(sc.path)}
                        className="btn-subtle-green text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open in RStudio
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* ── 3. Send Extraction Results to RStudio ───────────────────── */}
          <section className="card space-y-3 p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Open Extraction Results in RStudio
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Generates an inspection R script that loads the selected run&apos;s{' '}
                <code>annotation_summary.csv</code> and FASTA sequences straight into RStudio.
              </p>
            </div>

            {extractions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No extraction runs found for this project yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                {extractions.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {ex.label || ex.id}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {ex.selectionMode} · {ex.successCount} succeeded ·{' '}
                        {new Date(ex.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      disabled={!info?.detected || busyAction !== null}
                      onClick={() => void handleOpenExtraction(ex.id)}
                      className="btn-secondary text-xs"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Inspect in RStudio
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
