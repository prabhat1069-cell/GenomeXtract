import React, { useState } from 'react';
import { DatabaseZap, CheckCircle2, RefreshCw, ShieldCheck, Loader2, FolderOpen } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatBp, formatDuration, formatNumber } from '../utils/format';

export const GenomeIndexingPage: React.FC = () => {
  const { activeProject, chromosomes, refreshAll, pushNotification, setActivePage } = useApp();
  const [indexing, setIndexing] = useState(false);
  const [lastDuration, setLastDuration] = useState<number | null>(null);

  if (!activeProject || !activeProject.referenceFastaPath) {
    return (
      <EmptyState
        icon={DatabaseZap}
        title="No Reference FASTA Imported"
        description="Import a reference FASTA file first to build an Rsamtools .fai index for fast random-access extraction."
        actionLabel="Open FASTA Manager"
        onAction={() => setActivePage('fasta-manager')}
      />
    );
  }

  const handleBuildIndex = async (force: boolean) => {
    setIndexing(true);
    try {
      const res = await window.genomeXtract.indexGenome(activeProject.id, force);
      setLastDuration(res.durationMs);
      await refreshAll();
      pushNotification(
        'success',
        'FASTA Index Ready',
        `Indexed ${res.recordCount} records (${formatBp(res.totalLength)}) via Rsamtools.`
      );
    } catch (err) {
      pushNotification('error', 'Indexing Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setIndexing(false);
    }
  };

  const handleValidate = async () => {
    setIndexing(true);
    try {
      const res = await window.genomeXtract.validateIndex(activeProject.id);
      await refreshAll();
      pushNotification(
        res.valid ? 'success' : 'warning',
        'Index Validation',
        res.valid ? `Index verified (${res.recordCount} sequences).` : res.reason || 'Index invalid.'
      );
    } catch (err) {
      pushNotification('error', 'Validation Error', err instanceof Error ? err.message : String(err));
    } finally {
      setIndexing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Genome FASTA Indexing (Rsamtools)</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Generate and validate .fai indexes for O(1) random-access sequence retrieval directly from large reference FASTAs.
          </p>
        </div>

        <div className="flex gap-2">
          {activeProject.faiIndexPath && (
            <>
              <button disabled={indexing} onClick={() => void handleValidate()} className="btn-secondary">
                <ShieldCheck className="h-4 w-4" /> Validate Index
              </button>
              <button disabled={indexing} onClick={() => void handleBuildIndex(true)} className="btn-secondary">
                <RefreshCw className="h-4 w-4" /> Regenerate Index
              </button>
            </>
          )}
          <button disabled={indexing} onClick={() => void handleBuildIndex(false)} className="btn-primary">
            {indexing ? <Loader2 className="h-4 w-4 animate-spin" /> : <DatabaseZap className="h-4 w-4" />}
            {activeProject.faiIndexPath ? 'Verify / Ensure Index' : 'Generate .fai Index'}
          </button>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 text-xs">
          <div className="rounded-lg bg-slate-50 p-3.5">
            <span className="text-slate-500">Index Status</span>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-900">
              {activeProject.faiValid ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-forest-700" /> Validated (.fai Ready)
                </>
              ) : (
                <span>Not Indexed / Unverified</span>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 p-3.5">
            <span className="text-slate-500">Indexed Sequences</span>
            <div className="mt-1 text-sm font-bold text-slate-900">
              {formatNumber(chromosomes.length)} ({formatBp(chromosomes.reduce((a, c) => a + c.length, 0))})
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 p-3.5">
            <span className="text-slate-500">Last Indexing Duration</span>
            <div className="mt-1 text-sm font-bold text-slate-900">
              {lastDuration !== null ? formatDuration(lastDuration) : '—'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3 text-xs">
          <div className="min-w-0">
            <div className="font-medium text-slate-700">FASTA Index Path (.fai)</div>
            <div className="truncate font-mono text-slate-500">
              {activeProject.faiIndexPath || 'Not generated yet'}
            </div>
          </div>
          {activeProject.faiIndexPath && (
            <button
              onClick={() => void window.genomeXtract.openPathInExplorer(activeProject.faiIndexPath!)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Open Location
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500">
          Note: Splitting chromosomes is optional. Sequence Extraction uses the indexed reference FASTA via{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">Rsamtools::FaFile</code> for direct random-access extraction.
        </p>
      </div>
    </div>
  );
};

