import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Eye,
  Download,
  FolderOpen,
  FileText,
  Trash2,
  ArrowUp,
  ArrowDown,
  Edit3,
  Check,
  X,
  Search,
  Layers,
  ChevronDown,
  ChevronUp,
  ImageDown,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { SequencePreviewModal } from '../components/common/SequencePreviewModal';
import { formatBytes, formatDateTime, formatDuration } from '../utils/format';
import {
  buildGeneStructureSvg,
  sanitizeStructureFilename,
  svgStringToJpgBase64,
} from '../utils/structureImage';
import type { ExtractionHistoryItem } from '../../shared/types';

type SortMode = 'custom' | 'date_desc' | 'date_asc' | 'chromosome_asc' | 'label_asc' | 'count_desc';
type GroupMode = 'none' | 'chromosome' | 'mode';

export const ResultsManagerPage: React.FC = () => {
  const { activeProject, pushNotification, setActivePage, refreshAll } = useApp();
  const [history, setHistory] = useState<ExtractionHistoryItem[]>([]);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');

  // Reorganize / filter / group states
  const [searchQuery, setSearchQuery] = useState('');
  const [chromosomeFilter, setChromosomeFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('custom');
  const [groupMode, setGroupMode] = useState<GroupMode>('none');

  // Rename label state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteFilesOnDisk, setDeleteFilesOnDisk] = useState(true);
  const [deleting, setDeleting] = useState(false);

  // Expanded chromosome gene lists
  const [expandedGenesMap, setExpandedGenesMap] = useState<Record<string, boolean>>({});

  const loadHistory = async () => {
    const items = await window.genomeXtract.listExtractionHistory(activeProject?.id);
    setHistory(items);
  };

  useEffect(() => {
    void loadHistory();
  }, [activeProject?.id]);

  const availableChromosomes = useMemo(() => {
    const set = new Set<string>();
    for (const item of history) {
      for (const cg of item.genesByChromosome || []) {
        set.add(cg.seqId);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [history]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = history.filter((item) => {
      if (chromosomeFilter !== 'ALL') {
        const hasChr = (item.genesByChromosome || []).some((c) => c.seqId === chromosomeFilter);
        if (!hasChr) return false;
      }
      if (!q) return true;
      if (item.id.toLowerCase().includes(q)) return true;
      if ((item.label || '').toLowerCase().includes(q)) return true;
      if (item.projectName.toLowerCase().includes(q)) return true;
      if (item.selectionMode.toLowerCase().includes(q)) return true;
      for (const cg of item.genesByChromosome || []) {
        if (cg.seqId.toLowerCase().includes(q)) return true;
        if (
          cg.genes.some(
            (g) => g.geneId.toLowerCase().includes(q) || g.geneName.toLowerCase().includes(q)
          )
        ) {
          return true;
        }
      }
      return false;
    });

    const sorted = [...filtered];
    if (sortMode === 'date_desc') {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else if (sortMode === 'date_asc') {
      sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else if (sortMode === 'chromosome_asc') {
      sorted.sort((a, b) => {
        const ca = a.genesByChromosome?.[0]?.seqId || 'zzz';
        const cb = b.genesByChromosome?.[0]?.seqId || 'zzz';
        return ca.localeCompare(cb) || b.createdAt.localeCompare(a.createdAt);
      });
    } else if (sortMode === 'label_asc') {
      sorted.sort((a, b) => {
        const la = (a.label || a.projectName).toLowerCase();
        const lb = (b.label || b.projectName).toLowerCase();
        return la.localeCompare(lb);
      });
    } else if (sortMode === 'count_desc') {
      sorted.sort((a, b) => b.successCount - a.successCount);
    } else {
      // custom order (already sorted by sortOrder ASC, createdAt DESC from DB)
      sorted.sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt));
    }
    return sorted;
  }, [history, searchQuery, chromosomeFilter, sortMode]);

  const groupedSections = useMemo(() => {
    if (groupMode === 'none') {
      return [{ title: null as string | null, items: filteredAndSorted }];
    }
    if (groupMode === 'mode') {
      const map = new Map<string, ExtractionHistoryItem[]>();
      for (const item of filteredAndSorted) {
        const key = `Selection Mode: ${item.selectionMode}`;
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(item);
      }
      return Array.from(map.entries()).map(([title, items]) => ({ title, items }));
    }
    // Group by chromosome
    const map = new Map<string, ExtractionHistoryItem[]>();
    for (const item of filteredAndSorted) {
      const chrs = item.genesByChromosome || [];
      if (chrs.length === 0) {
        const key = 'Unassigned / Other';
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(item);
      } else {
        for (const cg of chrs) {
          const key = `Chromosome ${cg.seqId}`;
          if (!map.has(key)) map.set(key, []);
          map.get(key)!.push(item);
        }
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([title, items]) => ({ title, items }));
  }, [filteredAndSorted, groupMode]);

  if (history.length === 0) {
    return (
      <EmptyState
        icon={Archive}
        title="No Extraction Results Yet"
        description="Run a gene, transcript, CDS, or protein extraction job to inspect sequences, CSV reports, and ZIP exports here."
        actionLabel="Go to Sequence Extraction"
        onAction={() => setActivePage('sequence-extraction')}
      />
    );
  }

  const buildStructureImagesForResult = async (item: ExtractionHistoryItem) => {
    const geneIds = (item.genesByChromosome || [])
      .flatMap((cg) => cg.genes.map((g) => g.geneId))
      .slice(0, 20);
    const images: Array<{ fileName: string; base64Data: string }> = [];
    for (const gid of geneIds) {
      try {
        const detail = await window.genomeXtract.getGeneHierarchy(item.projectId, gid);
        const svg = buildGeneStructureSvg(detail);
        const base64Data = await svgStringToJpgBase64(svg);
        images.push({ fileName: sanitizeStructureFilename(gid), base64Data });
      } catch {
        // Skip genes whose hierarchy cannot be loaded
      }
    }
    return images;
  };

  const handleSaveStructureJpg = async (item: ExtractionHistoryItem) => {
    const firstGid = item.genesByChromosome?.[0]?.genes?.[0]?.geneId;
    if (!firstGid) {
      pushNotification('warning', 'No Gene Structure', 'No genes found in this extraction result.');
      return;
    }
    try {
      const dest = await window.genomeXtract.saveFileDialog(
        sanitizeStructureFilename(firstGid),
        [{ name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }]
      );
      if (!dest) return;
      const detail = await window.genomeXtract.getGeneHierarchy(item.projectId, firstGid);
      const b64 = await svgStringToJpgBase64(buildGeneStructureSvg(detail));
      const savedPath = await window.genomeXtract.saveStructureJpgFile(dest, b64);
      // Also ensure 06_Gene_Structure/ in the result folder has it
      await window.genomeXtract.saveExtractionStructureImages(
        item.id,
        [{ fileName: sanitizeStructureFilename(firstGid), base64Data: b64 }],
        false
      );
      pushNotification('success', 'Structure JPG Saved', `Saved gene structure image to ${savedPath}`);
    } catch (err) {
      pushNotification('error', 'Save JPG Failed', err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportZip = async (item: ExtractionHistoryItem) => {
    const dest = await window.genomeXtract.saveFileDialog(
      `${(item.label || item.projectName).replace(/\s+/g, '_')}_${item.id}.zip`,
      [{ name: 'ZIP Archive', extensions: ['zip'] }]
    );
    if (!dest) return;
    // Ensure gene structure JPG image(s) exist in 06_Gene_Structure/ so they are included as separate files in the ZIP
    const images = await buildStructureImagesForResult(item);
    if (images.length > 0) {
      await window.genomeXtract.saveExtractionStructureImages(item.id, images, false);
    }
    const res = await window.genomeXtract.exportExtractionZip(item.id, dest);
    await loadHistory();
    pushNotification(
      'success',
      'ZIP Archive Created',
      `Packaged ${res.fileCount} files (${formatBytes(res.sizeBytes)}) to ${res.zipPath}`
    );
  };

  const handleSaveLabel = async (id: string) => {
    await window.genomeXtract.updateExtractionResult(id, { label: editLabel.trim() || null });
    setEditingId(null);
    await loadHistory();
    pushNotification('success', 'Result Updated', 'Updated extraction result label.');
  };

  const handleMove = async (id: string, direction: -1 | 1) => {
    const ordered = [...history].sort(
      (a, b) => a.sortOrder - b.sortOrder || b.createdAt.localeCompare(a.createdAt)
    );
    const idx = ordered.findIndex((x) => x.id === id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ordered.length) return;
    const temp = ordered[idx];
    ordered[idx] = ordered[swapIdx];
    ordered[swapIdx] = temp;
    await window.genomeXtract.reorderExtractionResults(ordered.map((x) => x.id));
    await loadHistory();
  };

  const handleDelete = async (item: ExtractionHistoryItem) => {
    setDeleting(true);
    try {
      await window.genomeXtract.deleteExtractionResult(item.id, deleteFilesOnDisk);
      setConfirmDeleteId(null);
      await loadHistory();
      await refreshAll();
      pushNotification(
        'success',
        'Extraction Deleted',
        deleteFilesOnDisk
          ? `Deleted result ${item.id} and removed its output folder.`
          : `Removed result ${item.id} from history (files kept on disk).`
      );
    } catch (err) {
      pushNotification('error', 'Delete Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const openPreview = (filePath: string, title: string) => {
    setPreviewTitle(title);
    setPreviewPath(filePath);
  };

  const canManualReorder =
    sortMode === 'custom' && groupMode === 'none' && !searchQuery.trim() && chromosomeFilter === 'ALL';

  const renderCard = (item: ExtractionHistoryItem, index: number, totalInList: number) => {
    const isConfirmingDelete = confirmDeleteId === item.id;
    const isEditingLabel = editingId === item.id;
    const chrGroups = item.genesByChromosome || [];

    return (
      <div key={`${item.id}_${index}`} className="card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-3">
          <div className="min-w-0 flex-1">
            {isEditingLabel ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveLabel(item.id);
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                  placeholder="Enter custom label (leave blank to use project name)..."
                  className="input-field max-w-sm py-1 text-xs"
                  autoFocus
                />
                <button
                  onClick={() => void handleSaveLabel(item.id)}
                  className="btn-primary px-2.5 py-1 text-xs"
                >
                  <Check className="h-3.5 w-3.5" /> Save
                </button>
                <button onClick={() => setEditingId(null)} className="btn-secondary px-2.5 py-1 text-xs">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {item.label ? item.label : item.projectName}
                </h3>
                {item.label && (
                  <span className="text-xs text-slate-500">({item.projectName})</span>
                )}
                <span className="rounded bg-forest-50 px-2 py-0.5 font-mono text-[11px] font-medium text-forest-800">
                  {item.assemblyVersion}
                </span>
                <span
                  title="Unique Extraction Run ID & output subfolder name inside Extractions/"
                  className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600"
                >
                  {item.id}
                </span>
              </div>
            )}
            <p className="mt-1 text-xs text-slate-500">
              Job {item.jobId} · Mode: {item.selectionMode} · Duration: {formatDuration(item.durationMs)} ·{' '}
              {formatDateTime(item.createdAt)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canManualReorder && (
              <>
                <button
                  disabled={index === 0}
                  onClick={() => void handleMove(item.id, -1)}
                  title="Move Up"
                  className="btn-secondary px-2 py-1.5 text-xs disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  disabled={index === totalInList - 1}
                  onClick={() => void handleMove(item.id, 1)}
                  title="Move Down"
                  className="btn-secondary px-2 py-1.5 text-xs disabled:opacity-40"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => {
                setEditingId(item.id);
                setEditLabel(item.label || '');
              }}
              title="Rename / Set Custom Label"
              className="btn-secondary px-2.5 py-1.5 text-xs"
            >
              <Edit3 className="h-3.5 w-3.5" /> Rename
            </button>
            <button
              onClick={() => void handleSaveStructureJpg(item)}
              title="Save Gene Structure Diagram as JPG"
              className="btn-secondary px-2.5 py-1.5 text-xs"
            >
              <ImageDown className="h-3.5 w-3.5" /> Save JPG
            </button>
            <button
              onClick={() => void window.genomeXtract.openPathInExplorer(item.outputDir)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Open Folder
            </button>
            <button
              onClick={() => void handleExportZip(item)}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Export ZIP
            </button>
            <button
              onClick={() => {
                setConfirmDeleteId(isConfirmingDelete ? null : item.id);
                setDeleteFilesOnDisk(true);
              }}
              title="Delete Extraction Result"
              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {isConfirmingDelete && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-rose-900">
                Delete extraction result <span className="font-mono">{item.id}</span>?
              </div>
              <label className="flex items-center gap-2 text-rose-800">
                <input
                  type="checkbox"
                  checked={deleteFilesOnDisk}
                  onChange={(e) => setDeleteFilesOnDisk(e.target.checked)}
                  className="rounded border-rose-300 text-rose-700"
                />
                <span>
                  Also delete output folder & FASTA/CSV files on disk ({item.outputDir})
                </span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={deleting}
                onClick={() => setConfirmDeleteId(null)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                disabled={deleting}
                onClick={() => void handleDelete(item)}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}

        {/* Chromosome-wise extracted gene names */}
        {chrGroups.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Extracted Genes (Chromosome-wise)
            </div>
            <div className="space-y-1.5">
              {chrGroups.map((cg) => {
                const expandKey = `${item.id}::${cg.seqId}`;
                const isExpanded = Boolean(expandedGenesMap[expandKey]);
                const limit = 12;
                const visibleGenes = isExpanded ? cg.genes : cg.genes.slice(0, limit);
                const hiddenCount = Math.max(0, cg.geneCount - visibleGenes.length);

                return (
                  <div key={cg.seqId} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded bg-forest-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-forest-900">
                      {cg.seqId} ({cg.geneCount})
                    </span>
                    {visibleGenes.map((g) => {
                      const showBoth = g.geneName && g.geneName !== g.geneId;
                      return (
                        <span
                          key={g.geneId}
                          title={showBoth ? `${g.geneName} (${g.geneId})` : g.geneId}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700"
                        >
                          {showBoth ? `${g.geneName} (${g.geneId})` : g.geneId}
                        </span>
                      );
                    })}
                    {cg.geneCount > limit && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGenesMap((prev) => ({
                            ...prev,
                            [expandKey]: !isExpanded,
                          }))
                        }
                        className="inline-flex items-center gap-0.5 text-[11px] font-medium text-forest-700 hover:underline"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3 w-3" /> Show less
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3 w-3" /> +{hiddenCount} more
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <span className="text-slate-500">Selected Genes</span>
            <div className="font-bold text-slate-900">{item.selectedGenesCount}</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <span className="text-slate-500">Transcripts</span>
            <div className="font-bold text-slate-900">{item.extractedTranscriptsCount}</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <span className="text-slate-500">CDS</span>
            <div className="font-bold text-slate-900">{item.cdsCount}</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <span className="text-slate-500">Succeeded</span>
            <div className="font-bold text-forest-700">{item.successCount}</div>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <span className="text-slate-500">Failed</span>
            <div className="font-bold text-rose-700">{item.failureCount}</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {item.geneFastaPath && (
            <button
              onClick={() => openPreview(item.geneFastaPath!, 'Gene Sequences (FASTA)')}
              className="btn-subtle-green px-3 py-1.5 text-xs"
            >
              <Eye className="h-3.5 w-3.5" /> Preview Genes FASTA
            </button>
          )}
          {item.transcriptFastaPath && (
            <button
              onClick={() => openPreview(item.transcriptFastaPath!, 'Spliced Transcripts (FASTA)')}
              className="btn-subtle-green px-3 py-1.5 text-xs"
            >
              <Eye className="h-3.5 w-3.5" /> Preview Transcripts FASTA
            </button>
          )}
          {item.cdsFastaPath && (
            <button
              onClick={() => openPreview(item.cdsFastaPath!, 'Coding Sequences (CDS FASTA)')}
              className="btn-subtle-green px-3 py-1.5 text-xs"
            >
              <Eye className="h-3.5 w-3.5" /> Preview CDS FASTA
            </button>
          )}
          {item.proteinFastaPath && (
            <button
              onClick={() => openPreview(item.proteinFastaPath!, 'Translated Proteins (FASTA)')}
              className="btn-subtle-green px-3 py-1.5 text-xs"
            >
              <Eye className="h-3.5 w-3.5" /> Preview Protein FASTA
            </button>
          )}
          {item.annotationCsvPath && (
            <button
              onClick={() => openPreview(item.annotationCsvPath!, 'Annotation Summary (CSV)')}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FileText className="h-3.5 w-3.5" /> Annotation CSV
            </button>
          )}
          {item.reportPath && (
            <button
              onClick={() => openPreview(item.reportPath!, 'Extraction Report')}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FileText className="h-3.5 w-3.5" /> Extraction Report
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Results & Downloads Manager</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Preview extracted Gene, Transcript, CDS, and Protein FASTA files, reorganize or group runs chromosome-wise, delete unwanted results, and export ZIP archives.
        </p>
      </div>

      {/* Reorganize & Filter Toolbar */}
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by gene name/ID, chromosome, label, or run ID..."
            className="input-field pl-8 text-xs"
          />
        </div>

        <select
          value={chromosomeFilter}
          onChange={(e) => setChromosomeFilter(e.target.value)}
          className="input-field w-44 text-xs"
        >
          <option value="ALL">All Chromosomes</option>
          {availableChromosomes.map((chr) => (
            <option key={chr} value={chr}>
              {chr}
            </option>
          ))}
        </select>

        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as SortMode)}
          className="input-field w-48 text-xs"
          title="Sort / Reorder Results"
        >
          <option value="custom">Order: Custom (↑ / ↓)</option>
          <option value="date_desc">Sort: Newest First</option>
          <option value="date_asc">Sort: Oldest First</option>
          <option value="chromosome_asc">Sort: Chromosome (A–Z)</option>
          <option value="label_asc">Sort: Name / Label (A–Z)</option>
          <option value="count_desc">Sort: Most Sequences</option>
        </select>

        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-slate-500" />
          <select
            value={groupMode}
            onChange={(e) => setGroupMode(e.target.value as GroupMode)}
            className="input-field w-44 text-xs"
            title="Group Results"
          >
            <option value="none">View: Flat List</option>
            <option value="chromosome">Group: By Chromosome</option>
            <option value="mode">Group: By Selection Mode</option>
          </select>
        </div>
      </div>

      {filteredAndSorted.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">
          No extraction results match your current filter.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((section) => (
            <div key={section.title || 'all'} className="space-y-3">
              {section.title && (
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-forest-800">
                    {section.title}
                  </h2>
                  <span className="text-xs text-slate-500">{section.items.length} result(s)</span>
                </div>
              )}
              <div className="space-y-4">
                {section.items.map((item, idx) => renderCard(item, idx, section.items.length))}
              </div>
            </div>
          ))}
        </div>
      )}

      <SequencePreviewModal
        filePath={previewPath}
        title={previewTitle}
        onClose={() => setPreviewPath(null)}
      />
    </div>
  );
};
