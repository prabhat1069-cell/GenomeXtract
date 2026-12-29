import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  ChevronRight,
  ChevronDown,
  Search,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { FileDropZone } from '../components/common/FileDropZone';
import { formatBytes, formatDuration, formatNumber } from '../utils/format';
import type { GeneHierarchyDetail, Gff3ValidationReport } from '../../shared/types';

interface SavedGff3Summary {
  geneCount: number;
  transcriptCount: number | null;
  exonCount: number | null;
  cdsCount: number | null;
  durationMs: number | null;
}

export const Gff3ExplorerPage: React.FC = () => {
  const { activeProject, jobs, refreshAll, pushNotification, setActivePage } = useApp();
  const [copyIntoProject, setCopyIntoProject] = useState(false);
  const [loading, setLoading] = useState(false);
  const [validation, setValidation] = useState<Gff3ValidationReport | null>(null);
  const [savedGeneCount, setSavedGeneCount] = useState<number | null>(null);

  const [hierarchyQuery, setHierarchyQuery] = useState('');
  const [hierarchyDetail, setHierarchyDetail] = useState<GeneHierarchyDetail | null>(null);
  const [expandedTx, setExpandedTx] = useState<Record<string, boolean>>({});
  const [matchingGenes, setMatchingGenes] = useState<Array<{ geneId: string; geneName: string; seqId: string }>>([]);

  const savedValidationFromJobs = useMemo<Gff3ValidationReport | null>(() => {
    if (!activeProject?.gff3Path) return null;
    const match = jobs.find(
      (j) =>
        j.projectId === activeProject.id &&
        j.jobType === 'annotation_validation' &&
        j.status === 'completed' &&
        j.resultJson
    );
    if (!match?.resultJson) return null;
    try {
      return JSON.parse(match.resultJson) as Gff3ValidationReport;
    } catch {
      return null;
    }
  }, [activeProject?.id, activeProject?.gff3Path, jobs]);

  const savedParseSummary = useMemo<SavedGff3Summary | null>(() => {
    if (!activeProject?.gff3Path) return null;
    const match = jobs.find(
      (j) =>
        j.projectId === activeProject.id &&
        j.jobType === 'gff3_parsing' &&
        j.status === 'completed' &&
        j.resultJson &&
        j.outputPath
    );
    let txCount: number | null = null;
    let exonCount: number | null = null;
    let cdsCount: number | null = null;
    let parseGenes: number | null = null;
    let durationMs: number | null = null;
    if (match?.resultJson) {
      try {
        const parsed = JSON.parse(match.resultJson) as Partial<{
          geneCount: number;
          transcriptCount: number;
          exonCount: number;
          cdsCount: number;
          durationMs: number;
        }>;
        if (typeof parsed.geneCount === 'number') parseGenes = parsed.geneCount;
        if (typeof parsed.transcriptCount === 'number') txCount = parsed.transcriptCount;
        if (typeof parsed.exonCount === 'number') exonCount = parsed.exonCount;
        if (typeof parsed.cdsCount === 'number') cdsCount = parsed.cdsCount;
        if (typeof parsed.durationMs === 'number') durationMs = parsed.durationMs;
      } catch {
        // Ignore malformed historical resultJson
      }
    }
    return {
      geneCount: savedGeneCount ?? parseGenes ?? 0,
      transcriptCount: txCount,
      exonCount,
      cdsCount,
      durationMs,
    };
  }, [activeProject?.id, activeProject?.gff3Path, jobs, savedGeneCount]);

  useEffect(() => {
    setValidation(null);
    setHierarchyDetail(null);
    setMatchingGenes([]);
    if (!activeProject?.id || !activeProject.gff3Path) {
      setSavedGeneCount(null);
      return;
    }
    let cancelled = false;
    window.genomeXtract
      .queryGenes({ projectId: activeProject.id, page: 1, pageSize: 10 })
      .then((res) => {
        if (!cancelled) setSavedGeneCount(res.total);
      })
      .catch(() => {
        if (!cancelled) setSavedGeneCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProject?.id, activeProject?.gff3Path]);

  const effectiveValidation = validation ?? savedValidationFromJobs;

  if (!activeProject) {
    return (
      <EmptyState
        icon={FileSpreadsheet}
        title="Select or Create a Genome Project First"
        description="GFF3 annotations are linked to a GenomeXtract project so seqids and coordinates can be validated against your FASTA assembly."
        actionLabel="Go to Genome Projects"
        onAction={() => setActivePage('projects')}
      />
    );
  }

  const handleImportGff3 = async (gffPath: string) => {
    setLoading(true);
    try {
      const res = await window.genomeXtract.importGff3(activeProject.id, gffPath, copyIntoProject);
      setValidation(res.validation);
      await refreshAll();
      pushNotification(
        res.validation.validationStatus === 'incompatible' ? 'warning' : 'success',
        'GFF3 Imported & Validated',
        `Loaded ${formatNumber(res.parseSummary.geneCount)} genes and ${formatNumber(
          res.parseSummary.transcriptCount
        )} transcripts.`
      );
    } catch (err) {
      pushNotification('error', 'GFF3 Import Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleBrowse = async () => {
    const p = await window.genomeXtract.selectGff3File();
    if (p) await handleImportGff3(p);
  };

  const handleRevalidate = async () => {
    setLoading(true);
    try {
      const val = await window.genomeXtract.validateAnnotations(activeProject.id);
      setValidation(val);
    } catch (err) {
      pushNotification('error', 'Validation Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSearchGenesForHierarchy = async () => {
    const res = await window.genomeXtract.queryGenes({
      projectId: activeProject.id,
      search: hierarchyQuery,
      page: 1,
      pageSize: 15,
    });
    setMatchingGenes(res.items.map((g) => ({ geneId: g.geneId, geneName: g.geneName, seqId: g.seqId })));
  };

  const loadHierarchy = async (geneId: string) => {
    try {
      const detail = await window.genomeXtract.getGeneHierarchy(activeProject.id, geneId);
      setHierarchyDetail(detail);
      const exp: Record<string, boolean> = {};
      detail.transcripts.forEach((t) => {
        exp[t.transcriptId] = true;
      });
      setExpandedTx(exp);
    } catch (err) {
      pushNotification('error', 'Hierarchy Error', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">GFF3 Annotation Manager & Hierarchy</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Import .gff3 / .gff files via rtracklayer, validate FASTA chromosome compatibility, and inspect parent-child feature trees.
          </p>
        </div>
        {activeProject.gff3Path && (
          <div className="flex gap-2">
            <button disabled={loading} onClick={() => void handleRevalidate()} className="btn-secondary">
              Re-validate Compatibility
            </button>
            <button onClick={() => setActivePage('gene-explorer')} className="btn-primary">
              Open Gene Explorer
            </button>
          </div>
        )}
      </div>

      {activeProject.gff3Path && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">Imported GFF3 Annotation Summary</h2>
              <p className="mt-0.5 truncate font-mono text-xs text-slate-500">{activeProject.gff3Path}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-50 px-3 py-1 text-xs font-semibold text-forest-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Saved in Project DB
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
            <div>
              <span className="text-slate-500">File Size</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {formatBytes(activeProject.gff3Size)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Compression</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {activeProject.gff3Path.toLowerCase().endsWith('.gz') ? 'GZIP Compressed' : 'Uncompressed'}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Saved Genes</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {savedParseSummary ? formatNumber(savedParseSummary.geneCount) : '—'}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Transcripts</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {savedParseSummary?.transcriptCount !== null && savedParseSummary?.transcriptCount !== undefined
                  ? formatNumber(savedParseSummary.transcriptCount)
                  : effectiveValidation
                  ? formatNumber(effectiveValidation.transcriptCount)
                  : '—'}
              </div>
            </div>
            <div>
              <span className="text-slate-500">CDS Segments</span>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {savedParseSummary?.cdsCount !== null && savedParseSummary?.cdsCount !== undefined
                  ? formatNumber(savedParseSummary.cdsCount)
                  : effectiveValidation
                  ? formatNumber(effectiveValidation.cdsCount)
                  : '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {activeProject.gff3Path ? 'Replace GFF3 Annotation File (Optional)' : 'Import GFF3 Annotation File'}
            </h2>
            {activeProject.gff3Path && (
              <p className="mt-0.5 text-xs text-slate-500">
                Your GFF3 file and parsed genes are already saved in this project — upload only if switching annotation files.
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={copyIntoProject}
              onChange={(e) => setCopyIntoProject(e.target.checked)}
              className="rounded border-slate-300 text-forest-700"
            />
            Copy GFF3 into project Reference/ directory
          </label>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-forest-200 bg-forest-50 py-10 text-forest-800">
            <Loader2 className="h-8 w-8 animate-spin" />
            <p className="mt-3 text-sm font-semibold">Parsing GFF3 & checking FASTA compatibility in R...</p>
          </div>
        ) : (
          <FileDropZone
            title="Drop GFF3 annotation file here (.gff3, .gff, .gff3.gz)"
            subtitle="Parses seqid, source, type, start, end, score, strand, phase, and ID/Parent attributes."
            acceptExtensions={['.gff3', '.gff', '.gff3.gz', '.gff.gz']}
            onFileSelected={(p) => void handleImportGff3(p)}
            onBrowseClick={handleBrowse}
          />
        )}
      </div>

      {effectiveValidation && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                FASTA & GFF3 Compatibility Report ({effectiveValidation.fileName})
              </h2>
              <p className="text-xs text-slate-500">
                {formatBytes(effectiveValidation.fileSizeBytes)} · {formatNumber(effectiveValidation.totalFeatures)} total features ·{' '}
                {formatDuration(effectiveValidation.durationMs)}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                effectiveValidation.validationStatus === 'compatible'
                  ? 'bg-forest-50 text-forest-800'
                  : effectiveValidation.validationStatus === 'warnings'
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {effectiveValidation.validationStatus === 'compatible' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : effectiveValidation.validationStatus === 'warnings' ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              {effectiveValidation.validationStatus.toUpperCase()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 text-xs">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Genes</div>
              <div className="mt-1 text-base font-bold text-slate-900">{formatNumber(effectiveValidation.geneCount)}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Transcripts</div>
              <div className="mt-1 text-base font-bold text-slate-900">{formatNumber(effectiveValidation.transcriptCount)}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Exons</div>
              <div className="mt-1 text-base font-bold text-slate-900">{formatNumber(effectiveValidation.exonCount)}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">CDS</div>
              <div className="mt-1 text-base font-bold text-slate-900">{formatNumber(effectiveValidation.cdsCount)}</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Matching SeqIDs</div>
              <div className="mt-1 text-base font-bold text-forest-700">
                {effectiveValidation.matchingSeqIds.length}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Coordinate Errors</div>
              <div className="mt-1 text-base font-bold text-rose-700">
                {effectiveValidation.invalidCoordinatesCount + effectiveValidation.outOfBoundsCount}
              </div>
            </div>
          </div>

          {(effectiveValidation.missingInFastaSeqIds.length > 0 ||
            effectiveValidation.missingParentCount > 0 ||
            effectiveValidation.outOfBoundsCount > 0) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              {effectiveValidation.missingInFastaSeqIds.length > 0 && (
                <div>
                  <strong>Unmatched GFF3 seqids (missing in FASTA):</strong>{' '}
                  {effectiveValidation.missingInFastaSeqIds.join(', ')}
                </div>
              )}
              {effectiveValidation.outOfBoundsCount > 0 && (
                <div>
                  <strong>Out-of-bounds features:</strong> {effectiveValidation.outOfBoundsCount} feature(s) exceed FASTA chromosome length.
                </div>
              )}
              {effectiveValidation.missingParentCount > 0 && (
                <div>
                  <strong>Missing Parent attributes:</strong> {effectiveValidation.missingParentCount} child feature(s) lack Parent IDs.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeProject.gff3Path && (
        <div className="card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Biological Hierarchy Inspector (Gene → Transcript → Exon / CDS)
          </h2>
          <div className="flex gap-2">
            <input
              value={hierarchyQuery}
              onChange={(e) => setHierarchyQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSearchGenesForHierarchy()}
              placeholder="Search gene ID or name to inspect its hierarchy..."
              className="input-field max-w-md"
            />
            <button onClick={() => void handleSearchGenesForHierarchy()} className="btn-secondary">
              <Search className="h-4 w-4" /> Find Genes
            </button>
          </div>

          {matchingGenes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {matchingGenes.map((g) => (
                <button
                  key={g.geneId}
                  onClick={() => void loadHierarchy(g.geneId)}
                  className="btn-subtle-green px-3 py-1 text-xs"
                >
                  {g.geneId} ({g.geneName}) · {g.seqId}
                </button>
              ))}
            </div>
          )}

          {hierarchyDetail && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <span className="font-mono text-sm font-bold text-forest-800">
                    {hierarchyDetail.gene.geneId}
                  </span>{' '}
                  <span className="font-semibold text-slate-700">({hierarchyDetail.gene.geneName})</span>
                  <span className="ml-3 font-mono text-slate-500">
                    {hierarchyDetail.gene.seqId}:{formatNumber(hierarchyDetail.gene.start)}-
                    {formatNumber(hierarchyDetail.gene.end)} ({hierarchyDetail.gene.strand})
                  </span>
                </div>
                <span className="text-slate-600">
                  {hierarchyDetail.transcripts.length} transcript(s)
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {hierarchyDetail.transcripts.map((tx) => {
                  const open = Boolean(expandedTx[tx.transcriptId]);
                  return (
                    <div key={tx.transcriptId} className="rounded-lg border border-slate-200 bg-white p-3">
                      <button
                        onClick={() =>
                          setExpandedTx((p) => ({ ...p, [tx.transcriptId]: !p[tx.transcriptId] }))
                        }
                        className="flex w-full items-center justify-between text-left font-medium text-slate-900"
                      >
                        <span className="flex items-center gap-1.5">
                          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          <span className="font-mono text-forest-800">{tx.transcriptId}</span>
                          <span className="text-slate-500">
                            ({formatNumber(tx.start)}–{formatNumber(tx.end)}, strand {tx.strand})
                          </span>
                        </span>
                        <span className="text-slate-500">
                          {tx.exons.length} exons · {tx.cds.length} CDS
                        </span>
                      </button>

                      {open && (
                        <div className="mt-2 ml-5 grid grid-cols-1 gap-3 border-l-2 border-forest-200 pl-3 md:grid-cols-2">
                          <div>
                            <div className="mb-1 font-semibold text-slate-600">Exons (5'→3')</div>
                            <ul className="space-y-1 font-mono text-[11px] text-slate-700">
                              {tx.exons.map((ex) => (
                                <li key={`${ex.id}_${ex.rank}`}>
                                  Exon {ex.rank}: {formatNumber(ex.start)}–{formatNumber(ex.end)} (
                                  {formatNumber(ex.end - ex.start + 1)} bp)
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="mb-1 font-semibold text-slate-600">CDS Segments (5'→3')</div>
                            {tx.cds.length === 0 ? (
                              <div className="text-slate-400">No CDS segments (non-coding)</div>
                            ) : (
                              <ul className="space-y-1 font-mono text-[11px] text-slate-700">
                                {tx.cds.map((c) => (
                                  <li key={`${c.id}_${c.rank}`}>
                                    CDS {c.rank}: {formatNumber(c.start)}–{formatNumber(c.end)} (phase={c.phase})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

