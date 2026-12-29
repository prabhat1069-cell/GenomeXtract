import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Dna,
  GitBranch,
  ImageDown,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatNumber } from '../utils/format';
import {
  buildGeneStructureSvg,
  sanitizeStructureFilename,
  svgStringToJpgBase64,
} from '../utils/structureImage';
import type { GeneFeatureSummary, GeneHierarchyDetail, SavedGeneStructure } from '../../shared/types';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeId(): string {
  return `gs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Serialise the current SVG element to a compact string. */
function captureSvg(container: HTMLDivElement | null): string {
  const svgEl = container?.querySelector('svg');
  if (!svgEl) return '';
  return new XMLSerializer().serializeToString(svgEl);
}

// ── sub-component: saved structure card ──────────────────────────────────────

interface SavedCardProps {
  item: SavedGeneStructure;
  onLoad: (item: SavedGeneStructure) => void;
  onSaveJpg: (item: SavedGeneStructure) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, label: string) => void;
}

const SavedCard: React.FC<SavedCardProps> = ({ item, onLoad, onSaveJpg, onDelete, onRename }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.label);
  const [expanded, setExpanded] = useState(false);

  const commitRename = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== item.label) onRename(item.id, trimmed);
    setEditing(false);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
      <div className="flex items-start gap-3 p-4">
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') {
                  setDraft(item.label);
                  setEditing(false);
                }
              }}
              className="input-field w-full text-xs"
            />
          ) : (
            <button
              className="text-left text-sm font-semibold text-slate-900 hover:text-forest-700 dark:text-slate-100 dark:hover:text-forest-400"
              onClick={() => setEditing(true)}
              title="Click to rename"
            >
              {item.label}
            </button>
          )}
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {item.geneId} · {item.chromosome} ({item.strand}) · {item.transcriptCount} transcript
            {item.transcriptCount !== 1 ? 's' : ''} ·{' '}
            {formatNumber(item.geneStart)}–{formatNumber(item.geneEnd)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
            Saved {new Date(item.savedAt).toLocaleString()}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => setExpanded((v) => !v)}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-300"
            title={expanded ? 'Collapse preview' : 'Expand SVG preview'}
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          <button
            onClick={() => onLoad(item)}
            className="rounded p-1.5 text-forest-600 hover:bg-forest-50 hover:text-forest-800 dark:hover:bg-forest-950 dark:hover:text-forest-400"
            title="Reload into viewer"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            onClick={() => onSaveJpg(item)}
            className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-forest-700 dark:text-slate-300 dark:hover:bg-slate-700"
            title="Save structure as JPG"
          >
            <ImageDown className="h-4 w-4" />
          </button>
          <button
            onClick={() => onDelete(item.id)}
            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
            title="Delete saved structure"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {expanded && item.svgSnapshot && (
        <div
          className="overflow-x-auto rounded-b-xl border-t border-slate-100 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900"
          dangerouslySetInnerHTML={{ __html: item.svgSnapshot }}
        />
      )}
    </div>
  );
};

// ── main component ────────────────────────────────────────────────────────────

export const GeneStructureViewerPage: React.FC = () => {
  const {
    activeProject,
    focusedGeneId,
    setFocusedGeneId,
    setSelectedGeneIds,
    setActivePage,
    pushNotification,
  } = useApp();

  const [geneInput, setGeneInput] = useState(focusedGeneId || '');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<GeneHierarchyDetail | null>(null);
  const [suggestions, setSuggestions] = useState<GeneFeatureSummary[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [savedStructures, setSavedStructures] = useState<SavedGeneStructure[]>([]);
  const [showSaved, setShowSaved] = useState(false);

  const inFlightKeyRef = useRef<string | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);

  // ── load saved list ───────────────────────────────────────────────────────

  const loadSaved = useCallback(async () => {
    if (!activeProject) return;
    const list = await window.genomeXtract.listSavedStructures(activeProject.id);
    setSavedStructures(list);
  }, [activeProject?.id]);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  // ── visualize ────────────────────────────────────────────────────────────

  const loadGene = async (gid: string) => {
    const trimmed = gid.trim();
    if (!activeProject) return;
    if (!trimmed) {
      pushNotification(
        'warning',
        'Gene ID or Name Required',
        'Type a Gene ID or Gene Name (or pick from suggestions) before clicking Visualize.'
      );
      return;
    }
    const reqKey = `${activeProject.id}::${trimmed}`;
    if (inFlightKeyRef.current === reqKey) return;
    inFlightKeyRef.current = reqKey;
    setShowSuggestions(false);
    setLoading(true);
    try {
      const res = await window.genomeXtract.getGeneHierarchy(activeProject.id, trimmed);
      setDetail(res);
      setGeneInput(res.gene.geneId);
      if (focusedGeneId !== res.gene.geneId) setFocusedGeneId(res.gene.geneId);
    } catch (err) {
      pushNotification('error', 'Visualize Failed', err instanceof Error ? err.message : String(err));
    } finally {
      if (inFlightKeyRef.current === reqKey) inFlightKeyRef.current = null;
      setLoading(false);
    }
  };

  // ── save structure ────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (!detail || !activeProject) return;
    setSaving(true);
    try {
      const svgSnapshot = captureSvg(svgContainerRef.current);
      const item: SavedGeneStructure = {
        id: makeId(),
        projectId: activeProject.id,
        geneId: detail.gene.geneId,
        geneName: detail.gene.geneName,
        chromosome: detail.gene.seqId,
        strand: detail.gene.strand,
        geneStart: detail.gene.start,
        geneEnd: detail.gene.end,
        transcriptCount: detail.transcripts.length,
        label: `${detail.gene.geneId} — ${detail.gene.geneName}`,
        note: '',
        detailJson: detail,
        svgSnapshot,
        savedAt: new Date().toISOString(),
      };
      await window.genomeXtract.saveGeneStructure(item);
      await loadSaved();
      setShowSaved(true);
      pushNotification(
        'success',
        'Structure Saved',
        `Gene structure for ${detail.gene.geneId} has been saved and can be revisited at any time.`
      );
    } catch (err) {
      pushNotification('error', 'Save Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // ── save structure as JPG ─────────────────────────────────────────────────

  const handleSaveJpg = async (targetDetail: GeneHierarchyDetail) => {
    try {
      const dest = await window.genomeXtract.saveFileDialog(
        sanitizeStructureFilename(targetDetail.gene.geneId),
        [{ name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }]
      );
      if (!dest) return;
      const svgMarkup = buildGeneStructureSvg(targetDetail);
      const b64 = await svgStringToJpgBase64(svgMarkup);
      const savedPath = await window.genomeXtract.saveStructureJpgFile(dest, b64);
      pushNotification('success', 'JPG Saved', `Gene structure image saved to ${savedPath}`);
    } catch (err) {
      pushNotification('error', 'Save JPG Failed', err instanceof Error ? err.message : String(err));
    }
  };

  // ── load from saved card ──────────────────────────────────────────────────

  const handleLoadSaved = (item: SavedGeneStructure) => {
    setDetail(item.detailJson);
    setGeneInput(item.geneId);
    setFocusedGeneId(item.geneId);
    setShowSaved(false);
  };

  // ── delete saved ──────────────────────────────────────────────────────────

  const handleDeleteSaved = async (id: string) => {
    await window.genomeXtract.deleteSavedStructure(id);
    await loadSaved();
  };

  // ── rename saved ──────────────────────────────────────────────────────────

  const handleRenameSaved = async (id: string, label: string) => {
    await window.genomeXtract.updateSavedStructure(id, { label });
    await loadSaved();
  };

  // ── autocomplete suggestions ──────────────────────────────────────────────

  useEffect(() => {
    if (focusedGeneId && activeProject?.gff3Path) {
      setGeneInput(focusedGeneId);
      if (detail?.gene.geneId !== focusedGeneId) void loadGene(focusedGeneId);
    }
  }, [focusedGeneId, activeProject?.id]);

  useEffect(() => {
    if (!activeProject?.gff3Path) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      window.genomeXtract
        .queryGenes({ projectId: activeProject.id, search: geneInput.trim(), page: 1, pageSize: 8 })
        .then((res) => setSuggestions(res.items))
        .catch(() => setSuggestions([]));
    }, 150);
    return () => clearTimeout(timer);
  }, [activeProject?.id, activeProject?.gff3Path, geneInput]);

  // ── empty guard ───────────────────────────────────────────────────────────

  if (!activeProject || !activeProject.gff3Path) {
    return (
      <EmptyState
        icon={GitBranch}
        title="No GFF3 Annotations Loaded"
        description="Import a GFF3 file and select a gene from Gene Explorer to visualize exons, introns, CDS, UTRs, and transcript isoforms."
        actionLabel="Open Gene Explorer"
        onAction={() => setActivePage('gene-explorer')}
      />
    );
  }

  const svgWidth = 860;
  const padX = 36;
  const drawWidth = svgWidth - padX * 2;

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Gene Structure Visualizer
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Coordinate-accurate graphical view of gene boundaries, exons, introns, CDS, UTRs, and
            strand direction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search box + suggestions */}
          <div className="relative">
            <input
              value={geneInput}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onChange={(e) => {
                setGeneInput(e.target.value);
                setShowSuggestions(true);
              }}
              onKeyDown={(e) => e.key === 'Enter' && void loadGene(geneInput)}
              placeholder="Enter Gene ID or Name..."
              className="input-field w-72 font-mono text-xs"
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
                {suggestions.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setGeneInput(g.geneId);
                      void loadGene(g.geneId);
                    }}
                    className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-forest-50 last:border-b-0 dark:border-slate-700 dark:hover:bg-forest-950"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {g.geneId}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {g.geneName !== g.geneId ? `${g.geneName} · ` : ''}
                        {g.seqId}:{formatNumber(g.start)}–{formatNumber(g.end)} ({g.strand})
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                      {g.transcriptCount} tx
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button disabled={loading} onClick={() => void loadGene(geneInput)} className="btn-primary">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Visualize
          </button>

          {/* Save structure */}
          {detail && (
            <>
              <button
                disabled={saving}
                onClick={handleSave}
                className="btn-subtle-green"
                title="Save this gene structure as a named snapshot"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <BookmarkPlus className="h-4 w-4" />
                )}
                Save Structure
              </button>
              <button
                onClick={() => void handleSaveJpg(detail)}
                className="btn-secondary text-xs"
                title="Export this gene structure diagram as a JPG image"
              >
                <ImageDown className="h-4 w-4" />
                Save JPG
              </button>
            </>
          )}

          {/* Saved structures toggle */}
          <button
            onClick={() => setShowSaved((v) => !v)}
            className={[
              'relative rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
              showSaved
                ? 'border-forest-600 bg-forest-50 text-forest-800 dark:border-forest-500 dark:bg-forest-950 dark:text-forest-300'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
            ].join(' ')}
            title="View saved gene structure snapshots"
          >
            Saved ({savedStructures.length})
            {!showSaved && savedStructures.length > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-forest-600 text-[9px] font-bold text-white">
                {savedStructures.length > 9 ? '9+' : savedStructures.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ── Saved structures panel ──────────────────────────────────────────── */}
      {showSaved && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Saved Gene Structures ({savedStructures.length})
            </h2>
            <button
              onClick={() => setShowSaved(false)}
              className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {savedStructures.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No saved structures yet. Visualize a gene and click <strong>Save Structure</strong> to
              bookmark it here.
            </p>
          ) : (
            <div className="space-y-3">
              {savedStructures.map((s) => (
                <SavedCard
                  key={s.id}
                  item={s}
                  onLoad={handleLoadSaved}
                  onSaveJpg={(item) => void handleSaveJpg(item.detailJson)}
                  onDelete={handleDeleteSaved}
                  onRename={handleRenameSaved}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Main viewer ──────────────────────────────────────────────────────── */}
      {!detail ? (
        <EmptyState
          icon={GitBranch}
          title="Select a Gene to Visualize"
          description="Pick any gene in Gene Explorer or type a Gene ID / Name above and click Visualize to render its multi-transcript exon/intron/CDS/UTR diagram."
          actionLabel="Browse Genes"
          onAction={() => setActivePage('gene-explorer')}
        />
      ) : (
        <div className="card space-y-5 p-5">
          {/* Gene header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-700">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-mono text-lg font-bold text-forest-800 dark:text-forest-400">
                  {detail.gene.geneId}
                </h2>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-300">
                  {detail.gene.geneName}
                </span>
                <span className="rounded-md bg-forest-50 px-2 py-0.5 font-mono text-xs font-semibold text-forest-800 dark:bg-forest-950 dark:text-forest-400">
                  Strand: {detail.gene.strand}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                {detail.gene.seqId}:{formatNumber(detail.gene.start)}–{formatNumber(detail.gene.end)}{' '}
                ({formatNumber(detail.gene.length)} bp) · {detail.transcripts.length} transcript(s)
              </p>
            </div>

            <button
              onClick={() => {
                setSelectedGeneIds([detail.gene.geneId]);
                setActivePage('sequence-extraction');
              }}
              className="btn-primary text-xs"
            >
              <Dna className="h-4 w-4" /> Extract This Gene
            </button>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-5 rounded-sm border border-forest-600 bg-forest-200" />{' '}
              Exon
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-4 w-5 rounded-sm bg-forest-700" /> CDS (Coding)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-5 rounded-sm bg-amber-400" /> UTR
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-6 bg-slate-400" /> Intron (
              {detail.gene.strand === '-' ? "← 3'–5'" : "5'–3' →"})
            </span>
          </div>

          {/* SVG diagram */}
          <div
            ref={svgContainerRef}
            className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900"
          >
            {(() => {
              const gStart = detail.gene.start;
              const gLen = Math.max(1, detail.gene.end - detail.gene.start + 1);
              const toX = (pos: number) => padX + ((pos - gStart) / gLen) * drawWidth;
              const rowH = 56;
              const rowCount = Math.max(1, detail.transcripts.length);
              const svgHeight = Math.max(120, 50 + rowCount * rowH);

              return (
                <svg width={svgWidth} height={svgHeight} className="block">
                  {/* Coordinate ruler */}
                  <line
                    x1={padX}
                    y1={24}
                    x2={svgWidth - padX}
                    y2={24}
                    stroke="#94a3b8"
                    strokeWidth={1.5}
                  />
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const x = padX + frac * drawWidth;
                    const coord = Math.round(gStart + frac * (gLen - 1));
                    return (
                      <g key={frac}>
                        <line x1={x} y1={19} x2={x} y2={29} stroke="#64748b" strokeWidth={1.5} />
                        <text
                          x={x}
                          y={14}
                          textAnchor="middle"
                          fontSize={10}
                          className="fill-slate-600 dark:fill-slate-300"
                          fontFamily="monospace"
                        >
                          {formatNumber(coord)}
                        </text>
                      </g>
                    );
                  })}

                  {detail.transcripts.length === 0 ? (
                    <g>
                      <text
                        x={padX}
                        y={52}
                        fontSize={11}
                        fontWeight={600}
                        className="fill-slate-600 dark:fill-slate-300"
                        fontFamily="monospace"
                      >
                        {detail.gene.geneId} (No child transcript/mRNA records in GFF3 — showing gene
                        span)
                      </text>
                      <rect
                        x={padX}
                        y={64}
                        width={drawWidth}
                        height={18}
                        rx={3}
                        fill="#d9ece1"
                        stroke="#216547"
                        strokeWidth={1.5}
                      />
                    </g>
                  ) : (
                    detail.transcripts.map((tx, idx) => {
                      const y = 62 + idx * rowH;
                      const txX1 = toX(tx.start);
                      const txX2 = Math.max(txX1 + 2, toX(tx.end));

                      return (
                        <g key={tx.transcriptId}>
                          <text
                            x={padX}
                            y={y - 16}
                            fontSize={11}
                            fontWeight={600}
                            className="fill-slate-800 dark:fill-slate-100"
                            fontFamily="monospace"
                          >
                            {tx.transcriptId} ({tx.strand}) — {tx.exons.length} exon(s),{' '}
                            {tx.cds.length} CDS
                          </text>
                          <line
                            x1={txX1}
                            y1={y}
                            x2={txX2}
                            y2={y}
                            stroke="#94a3b8"
                            strokeWidth={2}
                          />
                          {tx.exons.map((ex, ei) => {
                            const x1 = toX(ex.start);
                            const w = Math.max(2, toX(ex.end) - x1);
                            return (
                              <rect
                                key={`ex_${ei}`}
                                x={x1}
                                y={y - 8}
                                width={w}
                                height={16}
                                rx={2}
                                fill="#d9ece1"
                                stroke="#216547"
                                strokeWidth={1.5}
                              >
                                <title>{`Exon ${ex.rank}: ${ex.start}-${ex.end}`}</title>
                              </rect>
                            );
                          })}
                          {tx.utrs.map((u, ui) => {
                            const x1 = toX(u.start);
                            const w = Math.max(2, toX(u.end) - x1);
                            return (
                              <rect
                                key={`utr_${ui}`}
                                x={x1}
                                y={y - 6}
                                width={w}
                                height={12}
                                rx={1.5}
                                fill="#fbbf24"
                              >
                                <title>{`${u.type}: ${u.start}-${u.end}`}</title>
                              </rect>
                            );
                          })}
                          {tx.cds.map((c, ci) => {
                            const x1 = toX(c.start);
                            const w = Math.max(2, toX(c.end) - x1);
                            return (
                              <rect
                                key={`cds_${ci}`}
                                x={x1}
                                y={y - 11}
                                width={w}
                                height={22}
                                rx={2}
                                className="fill-forest-700 dark:fill-forest-500"
                              >
                                <title>{`CDS ${c.rank}: ${c.start}-${c.end} (phase=${c.phase})`}</title>
                              </rect>
                            );
                          })}
                        </g>
                      );
                    })
                  )}
                </svg>
              );
            })()}
          </div>

          {/* Transcript table */}
          {detail.transcripts.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2">Transcript ID</th>
                    <th className="px-4 py-2 text-right">Start</th>
                    <th className="px-4 py-2 text-right">End</th>
                    <th className="px-4 py-2 text-center">Strand</th>
                    <th className="px-4 py-2 text-right">Exons</th>
                    <th className="px-4 py-2 text-right">CDS Segments</th>
                    <th className="px-4 py-2 text-right">UTRs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {detail.transcripts.map((tx) => (
                    <tr
                      key={tx.transcriptId}
                      className="hover:bg-slate-50 dark:hover:bg-slate-700/50"
                    >
                      <td className="px-4 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {tx.transcriptId}
                      </td>
                      <td className="px-4 py-2 text-right font-mono">{formatNumber(tx.start)}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatNumber(tx.end)}</td>
                      <td className="px-4 py-2 text-center font-mono">{tx.strand}</td>
                      <td className="px-4 py-2 text-right font-mono">{tx.exons.length}</td>
                      <td className="px-4 py-2 text-right font-mono">{tx.cds.length}</td>
                      <td className="px-4 py-2 text-right font-mono">{tx.utrs.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
