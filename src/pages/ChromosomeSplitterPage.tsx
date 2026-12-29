import React, { useState } from 'react';
import { Scissors, Download, CheckCircle2, FolderOpen, FileText, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { SequencePreviewModal } from '../components/common/SequencePreviewModal';
import { formatBytes, formatDuration, formatNumber } from '../utils/format';
import type { SplitResult } from '../../shared/types';

export const ChromosomeSplitterPage: React.FC = () => {
  const { activeProject, chromosomes, refreshAll, pushNotification, setActivePage } = useApp();
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    chromosomes.filter((c) => c.selected).map((c) => c.seqId)
  );
  const [splitting, setSplitting] = useState(false);
  const [lastSplit, setLastSplit] = useState<SplitResult | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  React.useEffect(() => {
    setSelectedIds(chromosomes.filter((c) => c.selected).map((c) => c.seqId));
  }, [chromosomes]);

  if (!activeProject || !activeProject.referenceFastaPath || chromosomes.length === 0) {
    return (
      <EmptyState
        icon={Scissors}
        title="No Reference FASTA Chromosomes Loaded"
        description="Create a project and import a reference FASTA file in FASTA Manager before splitting chromosomes."
        actionLabel="Open FASTA Manager"
        onAction={() => setActivePage('fasta-manager')}
      />
    );
  }

  const toggleId = (seqId: string) => {
    setSelectedIds((prev) =>
      prev.includes(seqId) ? prev.filter((id) => id !== seqId) : [...prev, seqId]
    );
  };

  const handleSplit = async (splitAll: boolean) => {
    setSplitting(true);
    try {
      const targetIds = splitAll ? chromosomes.map((c) => c.seqId) : selectedIds;
      if (targetIds.length === 0) {
        pushNotification('warning', 'No Records Selected', 'Select at least one chromosome/scaffold to split.');
        setSplitting(false);
        return;
      }
      await window.genomeXtract.setChromosomeSelection(activeProject.id, targetIds);
      const res = await window.genomeXtract.splitChromosomes(
        activeProject.id,
        splitAll ? undefined : targetIds
      );
      setLastSplit(res);
      await refreshAll();
      pushNotification(
        'success',
        'Chromosome Splitting Complete',
        `Split and verified ${res.totalSplit} chromosome FASTA file(s) in ${formatDuration(res.durationMs)}.`
      );
    } catch (err) {
      pushNotification('error', 'Splitting Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSplitting(false);
    }
  };

  const handleDownloadZip = async () => {
    const dest = await window.genomeXtract.saveFileDialog(
      `${activeProject.name.replace(/\s+/g, '_')}_chromosomes.zip`,
      [{ name: 'ZIP Archive', extensions: ['zip'] }]
    );
    if (!dest) return;
    try {
      const res = await window.genomeXtract.exportSplitChromosomesZip(activeProject.id, dest);
      pushNotification(
        'success',
        'ZIP Export Ready',
        `Exported ${res.fileCount} files (${formatBytes(res.sizeBytes)}) to ${res.zipPath}`
      );
    } catch (err) {
      pushNotification('error', 'ZIP Export Failed', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadSingle = async (sourcePath: string, seqId: string) => {
    const dest = await window.genomeXtract.saveFileDialog(`${seqId}.fasta`, [
      { name: 'FASTA File', extensions: ['fasta', 'fa'] },
    ]);
    if (!dest) return;
    await window.genomeXtract.copyFileTo(sourcePath, dest);
    pushNotification('success', 'Saved Chromosome FASTA', dest);
  };

  const splitCount = chromosomes.filter((c) => c.splitFilePath && c.splitVerified).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Chromosome-wise FASTA Splitter</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Streaming record-wise splitter preserving original headers, sequence integrity, and record order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={splitting || selectedIds.length === 0}
            onClick={() => void handleSplit(false)}
            className="btn-secondary"
          >
            {splitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
            Split Selected ({selectedIds.length})
          </button>
          <button disabled={splitting} onClick={() => void handleSplit(true)} className="btn-primary">
            {splitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
            Split All ({chromosomes.length})
          </button>
          <button
            disabled={splitCount === 0}
            onClick={() => void handleDownloadZip()}
            className="btn-subtle-green"
          >
            <Download className="h-4 w-4" /> Download All as ZIP
          </button>
        </div>
      </div>

      {lastSplit && (
        <div className="card flex flex-wrap items-center justify-between gap-4 border-forest-200 bg-forest-50/70 p-4 text-xs">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-forest-700" />
            <div>
              <div className="font-semibold text-forest-950">
                Split {lastSplit.totalSplit} file(s) · Failed verifications: {lastSplit.failedCount} ·{' '}
                {formatDuration(lastSplit.durationMs)}
              </div>
              <div className="font-mono text-forest-800">{lastSplit.outputDir}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setPreviewPath(lastSplit.reportTxtPath)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FileText className="h-3.5 w-3.5" /> Splitting Report
            </button>
            <button
              onClick={() => setPreviewPath(lastSplit.summaryCsvPath)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              Summary CSV
            </button>
            <button
              onClick={() => void window.genomeXtract.openPathInExplorer(lastSplit.outputDir)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Open Output Folder
            </button>
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSelectedIds(chromosomes.map((c) => c.seqId))}
              className="font-medium text-forest-700 hover:underline"
            >
              Select All
            </button>
            <span className="text-slate-300">|</span>
            <button
              onClick={() => setSelectedIds([])}
              className="font-medium text-slate-600 hover:underline"
            >
              Clear Selection
            </button>
          </div>
          <span className="text-slate-500">
            {splitCount} / {chromosomes.length} records split and verified on disk
          </span>
        </div>

        <div className="max-h-[480px] overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
              <tr>
                <th className="w-10 px-4 py-2.5">Pick</th>
                <th className="px-4 py-2.5">Sequence ID</th>
                <th className="px-4 py-2.5 text-right">Length (bp)</th>
                <th className="px-4 py-2.5 text-right">GC %</th>
                <th className="px-4 py-2.5">Split Output Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {chromosomes.map((c) => {
                const checked = selectedIds.includes(c.seqId);
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(c.seqId)}
                        className="rounded border-slate-300 text-forest-700 focus:ring-forest-600"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{c.seqId}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                      {formatNumber(c.length)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-700">
                      {c.gcContent !== null ? `${c.gcContent.toFixed(2)}%` : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      {c.splitFilePath ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-medium text-forest-800">
                          <CheckCircle2 className="h-3 w-3" />
                          {c.splitVerified ? 'Verified' : 'Written'} ({formatBytes(c.splitFileSize)})
                        </span>
                      ) : (
                        <span className="text-slate-400">Not split yet</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {c.splitFilePath && (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => setPreviewPath(c.splitFilePath)}
                            className="btn-secondary px-2 py-1 text-[11px]"
                          >
                            Preview
                          </button>
                          <button
                            onClick={() => void handleDownloadSingle(c.splitFilePath!, c.seqId)}
                            className="btn-subtle-green px-2 py-1 text-[11px]"
                          >
                            Save FASTA
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <SequencePreviewModal
        filePath={previewPath}
        title="Split Chromosome / Report Preview"
        onClose={() => setPreviewPath(null)}
      />
    </div>
  );
};

