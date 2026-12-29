import React, { useEffect, useState } from 'react';
import { Search, GitBranch, Dna, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatNumber } from '../utils/format';
import type { GeneFeatureSummary } from '../../shared/types';

export const GeneExplorerPage: React.FC = () => {
  const {
    activeProject,
    chromosomes,
    selectedGeneIds,
    setSelectedGeneIds,
    setFocusedGeneId,
    setActivePage,
    pushNotification,
  } = useApp();

  const [search, setSearch] = useState('');
  const [chromosome, setChromosome] = useState('ALL');
  const [strand, setStrand] = useState('ALL');
  const [sortBy, setSortBy] = useState<'start' | 'length' | 'geneId' | 'geneName'>('start');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [items, setItems] = useState<GeneFeatureSummary[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!activeProject || !activeProject.gff3Path) {
      setItems([]);
      setTotal(0);
      return;
    }
    window.genomeXtract
      .queryGenes({
        projectId: activeProject.id,
        search,
        chromosome,
        strand,
        sortBy,
        sortDir,
        page,
        pageSize,
      })
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
      });
  }, [activeProject, search, chromosome, strand, sortBy, sortDir, page]);

  if (!activeProject || !activeProject.gff3Path) {
    return (
      <EmptyState
        icon={Search}
        title="No GFF3 Annotation Loaded"
        description="Import a GFF3 annotation file in GFF3 Explorer to search, filter, and select genes."
        actionLabel="Open GFF3 Explorer"
        onAction={() => setActivePage('gff3-explorer')}
      />
    );
  }

  const toggleGene = (geneId: string) => {
    setSelectedGeneIds((prev) =>
      prev.includes(geneId) ? prev.filter((id) => id !== geneId) : [...prev, geneId]
    );
  };

  const handleExportCsv = async () => {
    const dest = await window.genomeXtract.saveFileDialog(
      `${activeProject.name.replace(/\s+/g, '_')}_genes.csv`,
      [{ name: 'CSV File', extensions: ['csv'] }]
    );
    if (!dest) return;
    const res = await window.genomeXtract.exportSelectedGenesCsv(
      activeProject.id,
      selectedGeneIds,
      dest
    );
    pushNotification(
      'success',
      'Annotations Exported',
      `Exported ${res.exportedCount} gene rows to ${res.filePath}`
    );
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Gene Explorer</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Search, filter, sort, and select annotated genes ({formatNumber(total)} matching records).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={() => void handleExportCsv()} className="btn-secondary">
            <Download className="h-4 w-4" />
            Export {selectedGeneIds.length > 0 ? `Selected (${selectedGeneIds.length})` : 'All'} CSV
          </button>
          <button
            disabled={selectedGeneIds.length === 0}
            onClick={() => setActivePage('sequence-extraction')}
            className="btn-primary"
          >
            <Dna className="h-4 w-4" /> Extract Selected ({selectedGeneIds.length})
          </button>
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search by Gene ID or Name..."
          className="input-field min-w-[220px] flex-1"
        />
        <select
          value={chromosome}
          onChange={(e) => {
            setChromosome(e.target.value);
            setPage(1);
          }}
          className="input-field w-44"
        >
          <option value="ALL">All Chromosomes</option>
          {chromosomes.map((c) => (
            <option key={c.id} value={c.seqId}>
              {c.seqId}
            </option>
          ))}
        </select>
        <select
          value={strand}
          onChange={(e) => {
            setStrand(e.target.value);
            setPage(1);
          }}
          className="input-field w-32"
        >
          <option value="ALL">All Strands</option>
          <option value="+">+ Strand</option>
          <option value="-">- Strand</option>
        </select>
        <select
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [sb, sd] = e.target.value.split(':') as [typeof sortBy, typeof sortDir];
            setSortBy(sb);
            setSortDir(sd);
          }}
          className="input-field w-44"
        >
          <option value="start:asc">Sort: Genomic Position</option>
          <option value="length:desc">Sort: Length (Longest)</option>
          <option value="length:asc">Sort: Length (Shortest)</option>
          <option value="geneId:asc">Sort: Gene ID (A–Z)</option>
          <option value="geneName:asc">Sort: Gene Name (A–Z)</option>
        </select>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                const pageIds = items.map((i) => i.geneId);
                setSelectedGeneIds((prev) => Array.from(new Set([...prev, ...pageIds])));
              }}
              className="font-medium text-forest-700 hover:underline"
            >
              Select Current Page
            </button>
            <span className="text-slate-300">|</span>
            <button
              onClick={() => setSelectedGeneIds([])}
              className="font-medium text-slate-600 hover:underline"
            >
              Clear Selection ({selectedGeneIds.length})
            </button>
          </div>
          <div className="flex items-center gap-2 text-slate-600">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded p-1 hover:bg-slate-200 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded p-1 hover:bg-slate-200 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="w-10 px-4 py-2.5">Pick</th>
                <th className="px-4 py-2.5">Gene ID</th>
                <th className="px-4 py-2.5">Gene Name</th>
                <th className="px-4 py-2.5">Chromosome</th>
                <th className="px-4 py-2.5 text-right">Start</th>
                <th className="px-4 py-2.5 text-right">End</th>
                <th className="px-4 py-2.5 text-center">Strand</th>
                <th className="px-4 py-2.5 text-right">Length</th>
                <th className="px-4 py-2.5 text-right">Transcripts</th>
                <th className="px-4 py-2.5 text-right">Structure</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((g) => {
                const checked = selectedGeneIds.includes(g.geneId);
                return (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleGene(g.geneId)}
                        className="rounded border-slate-300 text-forest-700 focus:ring-forest-600"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{g.geneId}</td>
                    <td className="px-4 py-2.5 text-slate-700">{g.geneName}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{g.seqId}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatNumber(g.start)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatNumber(g.end)}</td>
                    <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-700">
                      {g.strand}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatNumber(g.length)} bp</td>
                    <td className="px-4 py-2.5 text-right font-mono">{g.transcriptCount}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => {
                          setFocusedGeneId(g.geneId);
                          setActivePage('gene-structure');
                        }}
                        className="btn-subtle-green px-2 py-1 text-[11px]"
                      >
                        <GitBranch className="h-3 w-3" /> View
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

