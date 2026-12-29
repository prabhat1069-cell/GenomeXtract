import React, { useState } from 'react';
import { FileCode2, CheckCircle2, AlertTriangle, XCircle, Loader2, Scissors, DatabaseZap, Clock } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { FileDropZone } from '../components/common/FileDropZone';
import { formatBp, formatBytes, formatDuration, formatNumber } from '../utils/format';
import type { FastaValidationReport } from '../../shared/types';

export const FastaManagerPage: React.FC = () => {
  const { activeProject, chromosomes, refreshAll, pushNotification, setActivePage } = useApp();
  const [copyIntoProject, setCopyIntoProject] = useState(false);
  const [importing, setImporting] = useState(false);
  const [lastReport, setLastReport] = useState<FastaValidationReport | null>(null);
  const [filterText, setFilterText] = useState('');

  if (!activeProject) {
    return (
      <EmptyState
        icon={FileCode2}
        title="Select or Create a Genome Project First"
        description="A reference genome FASTA file must be associated with a GenomeXtract project."
        actionLabel="Go to Genome Projects"
        onAction={() => setActivePage('projects')}
      />
    );
  }

  const handleImportPath = async (fastaPath: string) => {
    setImporting(true);
    try {
      const report = await window.genomeXtract.importFasta(
        activeProject.id,
        fastaPath,
        copyIntoProject
      );
      setLastReport(report);
      await refreshAll();
      pushNotification(
        report.validationStatus === 'invalid' ? 'warning' : 'success',
        'FASTA Validated',
        `Detected ${report.recordCount} sequence records (${formatBp(report.totalLength)}).`
      );
    } catch (err) {
      pushNotification('error', 'FASTA Import Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleBrowse = async () => {
    const selected = await window.genomeXtract.selectFastaFile();
    if (selected) await handleImportPath(selected);
  };

  const filteredChroms = chromosomes.filter(
    (c) =>
      !filterText.trim() ||
      c.seqId.toLowerCase().includes(filterText.toLowerCase()) ||
      c.header.toLowerCase().includes(filterText.toLowerCase())
  );

  const totalBp = chromosomes.reduce((a, c) => a + c.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">FASTA Manager &amp; Chromosome Detection</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Stream-validate large FASTA genomes (.fa, .fasta, .fna, .fa.gz, .fasta.gz) without loading multi-GB files into RAM.
          </p>
        </div>
        {chromosomes.length > 0 && (
          <div className="flex gap-2">
            <button onClick={() => setActivePage('chromosome-splitter')} className="btn-secondary">
              <Scissors className="h-4 w-4" /> Split Chromosomes
            </button>
            <button onClick={() => setActivePage('genome-indexing')} className="btn-primary">
              <DatabaseZap className="h-4 w-4" /> Index Genome (.fai)
            </button>
          </div>
        )}
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Import Reference Genome FASTA</h2>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={copyIntoProject}
              onChange={(e) => setCopyIntoProject(e.target.checked)}
              className="rounded border-slate-300 text-forest-700 focus:ring-forest-600"
            />
            Copy FASTA into project Reference/ folder (unchecked links original path to avoid duplicating large 2.2+ GB files)
          </label>
        </div>

        {importing ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-forest-200 bg-forest-50 py-10 text-forest-800">
            <Loader2 className="h-8 w-8 animate-spin" />
            <p className="mt-3 text-sm font-semibold">
              Streaming FASTA validation &amp; chromosome detection in R…
            </p>
            <p className="mt-1 text-xs text-forest-700">
              Checking headers, duplicate IDs, IUPAC bases, lengths and GC content across all records.
            </p>
            {/* Large-file advisory */}
            <div className="mt-4 flex max-w-lg items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left text-xs text-amber-900">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>Large genome advisory:</strong> A 2 GB+ FASTA file typically takes{' '}
                <strong>5–20 minutes</strong> to fully scan and validate in a streaming R process.
                Progress updates appear in the{' '}
                <button
                  className="underline underline-offset-2 hover:text-amber-700"
                  onClick={() => setActivePage('processing-jobs')}
                >
                  Processing Jobs
                </button>{' '}
                panel. The UI may appear frozen — it is not. Do not close the application.
              </div>
            </div>
          </div>
        ) : (
          <FileDropZone
            title="Drop reference genome FASTA here (.fa, .fasta, .fna, .fa.gz, .fasta.gz)"
            subtitle="Large multi-gigabyte reference genomes are processed record-by-record via streaming I/O."
            acceptExtensions={['.fa', '.fasta', '.fna', '.fa.gz', '.fasta.gz']}
            onFileSelected={(p) => void handleImportPath(p)}
            onBrowseClick={handleBrowse}
          />
        )}
      </div>

      {activeProject.referenceFastaPath && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Imported Reference File Summary</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">{activeProject.referenceFastaPath}</p>
            </div>
            {lastReport && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  lastReport.validationStatus === 'valid'
                    ? 'bg-forest-50 text-forest-800'
                    : lastReport.validationStatus === 'warnings'
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {lastReport.validationStatus === 'valid' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : lastReport.validationStatus === 'warnings' ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                Status: {lastReport.validationStatus.toUpperCase()} ({formatDuration(lastReport.durationMs)})
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
            <div>
              <span className="text-slate-500">File Size</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatBytes(activeProject.referenceFastaSize)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Compression</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {activeProject.referenceFastaCompressed ? 'GZIP Compressed' : 'Uncompressed'}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Detected Records</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatNumber(chromosomes.length)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Total Genome Length</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">{formatBp(totalBp)}</div>
            </div>
            <div>
              <span className="text-slate-500">Overall GC%</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {lastReport?.overallGcContent !== null && lastReport?.overallGcContent !== undefined
                  ? `${lastReport.overallGcContent}%`
                  : chromosomes.length > 0
                  ? `${(
                      chromosomes.reduce((a, c) => a + (c.gcContent ?? 0) * c.length, 0) /
                      Math.max(1, totalBp)
                    ).toFixed(2)}%`
                  : '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {chromosomes.length > 0 && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Detected Chromosomes &amp; Scaffolds ({filteredChroms.length})
            </h2>
            <input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter sequence ID or header..."
              className="input-field max-w-xs py-1.5 text-xs"
            />
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
                <tr>
                  <th className="px-4 py-2.5">#</th>
                  <th className="px-4 py-2.5">Sequence ID</th>
                  <th className="px-4 py-2.5 text-right">Length (bp)</th>
                  <th className="px-4 py-2.5 text-right">GC %</th>
                  <th className="px-4 py-2.5 text-right">N Bases</th>
                  <th className="px-4 py-2.5">Validation</th>
                  <th className="px-4 py-2.5">Original FASTA Header</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredChroms.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2 text-slate-400">{c.recordIndex}</td>
                    <td className="px-4 py-2 font-mono font-semibold text-slate-900">{c.seqId}</td>
                    <td className="px-4 py-2 text-right font-mono text-slate-700">
                      {formatNumber(c.length)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-slate-700">
                      {c.gcContent !== null ? `${c.gcContent.toFixed(2)}%` : '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-slate-500">
                      {formatNumber(c.nCount)}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          c.validationStatus === 'valid'
                            ? 'bg-forest-50 text-forest-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {c.validationStatus}
                      </span>
                    </td>
                    <td className="max-w-md truncate px-4 py-2 font-mono text-[11px] text-slate-500">
                      {c.header}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
