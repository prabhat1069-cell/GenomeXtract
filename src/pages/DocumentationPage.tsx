import React from 'react';
import { BookOpen, Cpu, Dna, ShieldCheck } from 'lucide-react';

export const DocumentationPage: React.FC = () => {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900">GenomeXtract Desktop — Scientific & Technical Manual</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Architecture, biological extraction specifications, large-genome streaming, and R/Bioconductor setup guide.
        </p>
      </div>

      <div className="card p-6 space-y-4 text-sm text-slate-700">
        <div className="flex items-center gap-2 font-bold text-forest-800">
          <Dna className="h-5 w-5" /> 1. End-to-End Researcher Workflow
        </div>
        <ol className="list-decimal pl-5 space-y-1.5 text-xs leading-relaxed">
          <li><strong>Create a Genome Project</strong> in <em>Genome Projects</em> (initializes local <code>Reference/</code>, <code>FASTA_Chromosomes/</code>, <code>Reports/</code>, and <code>Extractions/</code> directories).</li>
          <li><strong>Import & Validate FASTA</strong> in <em>FASTA Manager</em> (.fa, .fasta, .fna, .fa.gz, .fasta.gz). Multi-GB files are streamed in line chunks without loading into memory.</li>
          <li><strong>Split Chromosomes (Optional)</strong> in <em>Chromosome Splitter</em> to write verified individual FASTA files and export a ZIP archive.</li>
          <li><strong>Index Reference Genome</strong> in <em>Genome Indexing</em> using <code>Rsamtools::indexFa</code> (.fai) for O(1) random-access sequence retrieval.</li>
          <li><strong>Import & Validate GFF3</strong> in <em>GFF3 Explorer</em> to verify seqid compatibility, coordinates, and inspect Gene → Transcript → Exon/CDS hierarchies.</li>
          <li><strong>Explore & Visualize</strong> genes in <em>Genome Explorer</em>, <em>Gene Explorer</em>, and <em>Gene Structure Viewer</em>.</li>
          <li><strong>Extract Sequences</strong> in <em>Sequence Extraction</em> (complete genes, 5&apos;→3&apos; spliced transcripts, phase-aware CDS, and validated protein translations).</li>
        </ol>
      </div>

      <div className="card p-6 space-y-3 text-xs text-slate-700">
        <div className="flex items-center gap-2 text-sm font-bold text-forest-800">
          <ShieldCheck className="h-5 w-5" /> 2. Biological Coordinate & Strand Rules
        </div>
        <ul className="list-disc pl-5 space-y-1.5">
          <li><strong>1-based inclusive coordinates:</strong> Matches GFF3 and SAMtools <code>.fai</code> specifications via <code>GenomicRanges::GRanges</code>.</li>
          <li><strong>Negative strand (<code>-</code>):</strong> Extracted nucleotide intervals are reverse-complemented via <code>Biostrings::getSeq</code> and exons/CDS segments are ordered 5&apos;→3&apos; (descending genomic coordinate) prior to concatenation.</li>
          <li><strong>CDS Phase & Incomplete CDS:</strong> GFF3 <code>phase</code> (0, 1, 2) trims leading offset nucleotides from the 5&apos;-most CDS segment. Sequences not divisible by 3 are flagged clearly as incomplete rather than silently fabricating misleading proteins.</li>
        </ul>
      </div>

      <div className="card p-6 space-y-3 text-xs text-slate-700">
        <div className="flex items-center gap-2 text-sm font-bold text-forest-800">
          <Cpu className="h-5 w-5" /> 3. R & Bioconductor Setup (Windows 10/11 x64)
        </div>
        <p>
          GenomeXtract supports <strong>Mode A (Existing R)</strong> and <strong>Mode B (Managed Isolated Library)</strong>. To install required packages manually in R, run:
        </p>
        <pre className="rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-emerald-300 overflow-x-auto">
{`install.packages(c("jsonlite", "BiocManager"))
BiocManager::install(c(
  "Biostrings", "GenomicRanges", "Rsamtools",
  "rtracklayer", "GenomicFeatures", "BiocParallel"
))`}
        </pre>
        <p className="text-slate-500">
          Or use the <strong>Runtime Manager</strong> screen inside GenomeXtract to install dependencies into an isolated user library without requiring administrator privileges.
        </p>
      </div>

      <div className="card p-6 space-y-2 text-xs text-slate-700">
        <div className="flex items-center gap-2 text-sm font-bold text-forest-800">
          <BookOpen className="h-5 w-5" /> 4. Strict Data Authenticity Policy
        </div>
        <p>
          GenomeXtract operates strictly on datasets explicitly imported by the researcher. It never preloads sample genomes or generates synthetic dashboard counts.
        </p>
      </div>
    </div>
  );
};

