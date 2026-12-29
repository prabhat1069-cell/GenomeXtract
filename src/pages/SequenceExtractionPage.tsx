import React, { useEffect, useState } from 'react';
import { Dna, Play, Loader2, FolderOpen, CheckCircle2, AlertTriangle, ImageDown } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatBp, formatDuration } from '../utils/format';
import {
  buildGeneStructureSvg,
  sanitizeStructureFilename,
  svgStringToJpgBase64,
} from '../utils/structureImage';
import type {
  ExtractionHistoryItem,
  ExtractionSelectionMode,
  ExtractionTargetType,
} from '../../shared/types';

export const SequenceExtractionPage: React.FC = () => {
  const {
    activeProject,
    chromosomes,
    selectedGeneIds,
    setSelectedGeneIds,
    refreshAll,
    pushNotification,
    setActivePage,
  } = useApp();

  const [selectionMode, setSelectionMode] = useState<ExtractionSelectionMode>('genes');
  const [manualGeneText, setManualGeneText] = useState(selectedGeneIds.join(', '));
  const [transcriptText, setTranscriptText] = useState('');
  const [selectedChr, setSelectedChr] = useState('');
  const [regionStart, setRegionStart] = useState('1');
  const [regionEnd, setRegionEnd] = useState('100000');

  const [extractTypes, setExtractTypes] = useState<ExtractionTargetType[]>([
    'gene',
    'transcript',
    'cds',
    'protein',
  ]);
  const [geneticCode, setGeneticCode] = useState(1);
  const [requireCompleteCds, setRequireCompleteCds] = useState(true);
  const [includeHeaderMetadata, setIncludeHeaderMetadata] = useState(true);
  const [upstreamBp, setUpstreamBp] = useState(2000);
  const [downstreamBp, setDownstreamBp] = useState(2000);
  const [promoterBp, setPromoterBp] = useState(2000);
  const [makeZip, setMakeZip] = useState(false);
  const [saveStructureJpg, setSaveStructureJpg] = useState(true);
  const [customOutputDir, setCustomOutputDir] = useState('');
  const [runLabel, setRunLabel] = useState('');

  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<ExtractionHistoryItem | null>(null);

  useEffect(() => {
    setManualGeneText(selectedGeneIds.join(', '));
  }, [selectedGeneIds]);

  useEffect(() => {
    if (chromosomes.length > 0 && !selectedChr) {
      setSelectedChr(chromosomes[0].seqId);
      setRegionEnd(String(Math.min(chromosomes[0].length, 200000)));
    }
  }, [chromosomes, selectedChr]);

  if (!activeProject || !activeProject.referenceFastaPath || !activeProject.gff3Path) {
    return (
      <EmptyState
        icon={Dna}
        title="Reference FASTA & GFF3 Required"
        description="Import both a reference FASTA genome and a GFF3 annotation file to extract genes, spliced transcripts, CDS, and translated proteins."
        actionLabel={!activeProject?.referenceFastaPath ? 'Import FASTA' : 'Import GFF3'}
        onAction={() =>
          setActivePage(!activeProject?.referenceFastaPath ? 'fasta-manager' : 'gff3-explorer')
        }
      />
    );
  }

  const toggleType = (t: ExtractionTargetType) => {
    setExtractTypes((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]
    );
  };

  const handleRunExtraction = async () => {
    if (extractTypes.length === 0) {
      pushNotification('warning', 'Select Output Type', 'Choose at least one sequence type to extract.');
      return;
    }

    const geneIds = manualGeneText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const transcriptIds = transcriptText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (selectionMode === 'genes' && geneIds.length === 0) {
      pushNotification('warning', 'No Genes Specified', 'Select genes in Gene Explorer or enter Gene IDs.');
      return;
    }
    if (selectionMode === 'transcripts' && transcriptIds.length === 0) {
      pushNotification('warning', 'No Transcripts Specified', 'Enter at least one Transcript ID.');
      return;
    }

    setRunning(true);
    try {
      const res = await window.genomeXtract.runExtraction({
        projectId: activeProject.id,
        selectionMode,
        geneIds,
        transcriptIds,
        chromosome: selectedChr || chromosomes[0]?.seqId,
        regionStart: parseInt(regionStart, 10) || 1,
        regionEnd: parseInt(regionEnd, 10) || 100000,
        extractTypes,
        outputDir: customOutputDir || undefined,
        label: runLabel.trim() || undefined,
        geneticCode,
        requireCompleteCds,
        includeHeaderMetadata,
        upstreamBp,
        downstreamBp,
        promoterBp,
        makeZip,
      });
      let finalResult = res;
      if (saveStructureJpg && activeProject) {
        const extractedGeneIds = (res.genesByChromosome || [])
          .flatMap((cg) => cg.genes.map((g) => g.geneId))
          .slice(0, 20);
        if (extractedGeneIds.length > 0) {
          const images: Array<{ fileName: string; base64Data: string }> = [];
          for (const gid of extractedGeneIds) {
            try {
              const detail = await window.genomeXtract.getGeneHierarchy(activeProject.id, gid);
              const svg = buildGeneStructureSvg(detail);
              const base64Data = await svgStringToJpgBase64(svg);
              images.push({ fileName: sanitizeStructureFilename(gid), base64Data });
            } catch {
              // Skip if gene hierarchy lookup fails for a gene
            }
          }
          if (images.length > 0) {
            const imgRes = await window.genomeXtract.saveExtractionStructureImages(
              res.id,
              images,
              makeZip
            );
            if (imgRes.zipArchivePath) {
              finalResult = { ...res, zipArchivePath: imgRes.zipArchivePath };
            }
          }
        }
      }

      setLastResult(finalResult);
      await refreshAll();
      pushNotification(
        'success',
        'Extraction Complete',
        `Extracted ${finalResult.successCount} sequences (${finalResult.failureCount} failed) in ${formatDuration(finalResult.durationMs)}.`
      );
    } catch (err) {
      pushNotification('error', 'Extraction Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Biological Sequence Extraction Engine</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            1-based inclusive coordinate extraction using Rsamtools indexed FASTA, Biostrings strand reverse-complementation, exon splicing, and GFF3 CDS phase translation.
          </p>
        </div>
        <button onClick={() => setActivePage('gene-explorer')} className="btn-secondary">
          Select Genes in Explorer ({selectedGeneIds.length})
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="card space-y-5 p-5 lg:col-span-2">
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Selection Scope
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  ['genes', 'Selected / List of Genes'],
                  ['transcripts', 'Specific Transcripts'],
                  ['chromosome', 'Entire Chromosome'],
                  ['region', 'Genomic Region'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSelectionMode(mode)}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    selectionMode === mode
                      ? 'border-forest-600 bg-forest-50 text-forest-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {selectionMode === 'genes' && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  Target Gene IDs (comma, space, or newline separated)
                </label>
                {selectedGeneIds.length > 0 && (
                  <button
                    onClick={() => {
                      setSelectedGeneIds([]);
                      setManualGeneText('');
                    }}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <textarea
                rows={4}
                value={manualGeneText}
                onChange={(e) => setManualGeneText(e.target.value)}
                placeholder="Select genes from Gene Explorer or paste exact GFF3 Gene IDs..."
                className="input-field font-mono text-xs"
              />
            </div>
          )}

          {selectionMode === 'transcripts' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Target Transcript / mRNA IDs
              </label>
              <textarea
                rows={4}
                value={transcriptText}
                onChange={(e) => setTranscriptText(e.target.value)}
                placeholder="Paste exact GFF3 transcript/mRNA IDs..."
                className="input-field font-mono text-xs"
              />
            </div>
          )}

          {(selectionMode === 'chromosome' || selectionMode === 'region') && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Chromosome / Scaffold</label>
                <select
                  value={selectedChr}
                  onChange={(e) => setSelectedChr(e.target.value)}
                  className="input-field"
                >
                  {chromosomes.map((c) => (
                    <option key={c.id} value={c.seqId}>
                      {c.seqId} ({formatBp(c.length)})
                    </option>
                  ))}
                </select>
              </div>
              {selectionMode === 'region' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Start (1-based)</label>
                    <input
                      type="number"
                      min={1}
                      value={regionStart}
                      onChange={(e) => setRegionStart(e.target.value)}
                      className="input-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">End</label>
                    <input
                      type="number"
                      min={1}
                      value={regionEnd}
                      onChange={(e) => setRegionEnd(e.target.value)}
                      className="input-field font-mono"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Biological Sequence Outputs
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  ['gene', 'Complete Gene Sequence (unspliced genomic span)'],
                  ['transcript', 'Spliced Transcript Sequence (5\'→3\' ordered exons)'],
                  ['cds', 'Coding Sequence (CDS with phase alignment)'],
                  ['protein', 'Protein Translation (from valid CDS)'],
                  ['flanks', 'Gene with Upstream & Downstream Flanks'],
                  ['promoter', 'Promoter Sequences (upstream of TSS)'],
                  ['exon', 'Individual Exons (5\'→3\' numbered)'],
                  ['intron', 'Intron Sequences (between consecutive exons)'],
                  ['utr', '5\' UTR & 3\' UTR Sequences'],
                ] as const
              ).map(([t, desc]) => (
                <label
                  key={t}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs ${
                    extractTypes.includes(t)
                      ? 'border-forest-600 bg-forest-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={extractTypes.includes(t)}
                    onChange={() => toggleType(t)}
                    className="mt-0.5 rounded border-slate-300 text-forest-700"
                  />
                  <div>
                    <div className="font-semibold uppercase text-slate-900">{t}</div>
                    <div className="text-slate-500">{desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="card flex flex-col justify-between space-y-5 p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">3. Translation & Output Options</h2>
              {!extractTypes.includes('protein') && (
                <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                  Protein disabled
                </span>
              )}
            </div>

            <div className={extractTypes.includes('protein') ? 'space-y-3' : 'space-y-3 opacity-60'}>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Genetic Code (for Protein Translation)
                </label>
                <select
                  value={geneticCode}
                  disabled={!extractTypes.includes('protein')}
                  onChange={(e) => setGeneticCode(Number(e.target.value))}
                  className="input-field text-xs disabled:cursor-not-allowed disabled:bg-slate-100"
                >
                  <option value={1}>1 — Standard Nuclear</option>
                  <option value={11}>11 — Bacterial, Archaeal & Plant Plastid</option>
                  <option value={2}>2 — Vertebrate Mitochondrial</option>
                  <option value={4}>4 — Mold/Protozoan Mitochondrial</option>
                  <option value={5}>5 — Invertebrate Mitochondrial</option>
                  <option value={6}>6 — Ciliate/Dasycladacean Nuclear</option>
                </select>
                {!extractTypes.includes('protein') && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Check <strong>protein</strong> in Step 2 to translate CDS into amino acids.
                  </p>
                )}
              </div>

              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={requireCompleteCds}
                  onChange={(e) => setRequireCompleteCds(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-forest-700"
                />
                <span>
                  Strict CDS validation: skip protein translation when CDS length is not divisible by 3
                </span>
              </label>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeHeaderMetadata}
                onChange={(e) => setIncludeHeaderMetadata(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-forest-700"
              />
              <span>
                Include coordinates, strand, parent gene, and length in FASTA headers (applies to Gene, Transcript, CDS, and Protein)
              </span>
            </label>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-700">Upstream (bp)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={upstreamBp}
                  onChange={(e) => setUpstreamBp(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-700">Downstream (bp)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={downstreamBp}
                  onChange={(e) => setDownstreamBp(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-700">Promoter (bp)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={promoterBp}
                  onChange={(e) => setPromoterBp(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="input-field text-xs"
                />
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={makeZip}
                onChange={(e) => setMakeZip(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-forest-700"
              />
              <span>
                Package all outputs (sequences, coordinate CSV/XLSX tables, QC reports, and structure JPG) into a ZIP archive
              </span>
            </label>

            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={saveStructureJpg}
                onChange={(e) => setSaveStructureJpg(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-forest-700"
              />
              <span>
                Save gene structure diagram(s) in <code className="font-mono">.jpg</code> format (<code className="font-mono">06_Gene_Structure/</code> &amp; included in ZIP)
              </span>
            </label>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Run Label (Optional)
              </label>
              <input
                value={runLabel}
                onChange={(e) => setRunLabel(e.target.value)}
                placeholder="e.g., Chr1 Drought Genes"
                className="input-field text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Custom Output Folder (Optional)
              </label>
              <div className="flex gap-2">
                <input
                  value={customOutputDir}
                  onChange={(e) => setCustomOutputDir(e.target.value)}
                  placeholder="Default: Project/Extractions/"
                  className="input-field text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const dir = await window.genomeXtract.selectDirectory('Select Extraction Output Directory');
                    if (dir) setCustomOutputDir(dir);
                  }}
                  className="btn-secondary px-3 text-xs"
                >
                  Browse
                </button>
                {customOutputDir && (
                  <button
                    type="button"
                    onClick={() => setCustomOutputDir('')}
                    className="btn-secondary px-2.5 text-xs"
                    title="Reset to default Project/Extractions/"
                  >
                    Reset
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Writes <code className="font-mono">01_Gene_Sequences/</code>, <code className="font-mono">02_Feature_Sequences/</code>, <code className="font-mono">03_Gene_Coordinates/</code> (CSV/XLSX), <code className="font-mono">04_Feature_Coordinates/</code> (CSV/XLSX), <code className="font-mono">05_QC/</code>, and optional <code className="font-mono">.zip</code>.
              </p>
            </div>
          </div>

          <button disabled={running} onClick={() => void handleRunExtraction()} className="btn-primary w-full py-2.5">
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {running ? 'Extracting in R Engine...' : 'Run Sequence Extraction'}
          </button>
        </div>
      </div>

      {lastResult && (
        <div className="card border-forest-200 bg-forest-50/60 p-5 text-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-forest-700" />
              <div>
                <div className="text-sm font-bold text-forest-950">
                  Extraction Complete — {lastResult.successCount} succeeded, {lastResult.failureCount} failed
                </div>
                <div className="font-mono text-forest-800">
                  {lastResult.id} · {lastResult.outputDir}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {lastResult.genesByChromosome && lastResult.genesByChromosome.length > 0 && (
                <button
                  onClick={async () => {
                    const firstGid = lastResult.genesByChromosome?.[0]?.genes?.[0]?.geneId;
                    if (!firstGid || !activeProject) return;
                    const dest = await window.genomeXtract.saveFileDialog(
                      sanitizeStructureFilename(firstGid),
                      [{ name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }]
                    );
                    if (!dest) return;
                    const detail = await window.genomeXtract.getGeneHierarchy(activeProject.id, firstGid);
                    const b64 = await svgStringToJpgBase64(buildGeneStructureSvg(detail));
                    const savedPath = await window.genomeXtract.saveStructureJpgFile(dest, b64);
                    pushNotification('success', 'JPG Saved', `Gene structure image saved to ${savedPath}`);
                  }}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  <ImageDown className="h-3.5 w-3.5" /> Save Structure JPG
                </button>
              )}
              <button
                onClick={() => void window.genomeXtract.openPathInExplorer(lastResult.outputDir)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open Output Folder
              </button>
              <button
                onClick={() => setActivePage('results-manager')}
                className="btn-primary px-3 py-1.5 text-xs"
              >
                Preview in Results Manager
              </button>
            </div>
          </div>

          {lastResult.genesByChromosome && lastResult.genesByChromosome.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-forest-200 bg-white/80 p-2.5">
              <span className="font-semibold text-forest-900">Extracted by Chromosome:</span>
              {lastResult.genesByChromosome.map((cg) => (
                <span key={cg.seqId} className="rounded bg-forest-100 px-2 py-0.5 font-mono text-[11px] text-forest-900">
                  {cg.seqId}: {cg.geneCount} gene(s)
                </span>
              ))}
            </div>
          )}

          {lastResult.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" /> Biological & Annotation Warnings ({lastResult.warnings.length})
              </div>
              <ul className="list-disc pl-4 space-y-0.5 max-h-28 overflow-auto">
                {lastResult.warnings.slice(0, 20).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

