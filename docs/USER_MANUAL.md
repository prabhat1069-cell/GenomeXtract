# GenomeXtract Desktop — User Manual & Known Limitations

## Step-by-Step Researcher Workflow
1. **Create a Genome Project** (`Genome Projects` -> `New Genome Project`): Enter organism, species, and assembly version. Choose a user-writable directory.
2. **Import Reference FASTA** (`FASTA Manager`): Browse or drop `.fa`, `.fasta`, `.fna`, `.fa.gz`, or `.fasta.gz`. Uncheck "Copy FASTA" for 2.2 GB+ genomes to avoid duplicating disk storage.
3. **Split Chromosomes** (`Chromosome Splitter`): Select all or specific chromosomes/scaffolds and split them into `FASTA_Chromosomes/`. Export all outputs as a ZIP archive.
4. **Build `.fai` Index** (`Genome Indexing`): Index the reference FASTA via `Rsamtools::indexFa`. Note that standard `.gz` files (non-BGZF) are streamed into a decompressed working copy in `Reference/` for `.fai` random access while keeping your original `.gz` untouched.
5. **Import GFF3** (`GFF3 Explorer`): Load `.gff3`/`.gff` and review the FASTA–GFF3 seqid and coordinate compatibility report.
6. **Explore & Visualize** (`Genome Explorer`, `Gene Explorer`, `Gene Structure Viewer`): Search genes, inspect chromosome gene density, and render exon/intron/CDS/UTR structures.
7. **Extract Sequences** (`Sequence Extraction` & `Results Manager`): Extract gene, spliced transcript, phase-aware CDS, and protein sequences, preview outputs, and export FASTA/CSV/ZIP.

## Known Limitations
- **GFF3 Memory Footprint**: `rtracklayer::import.gff3()` loads parsed `GRanges` annotation records into R memory and caches `gff3_granges.rds` per project. Very large GFF3 files (>1M features) require adequate system RAM (8 GB+ recommended).
- **BGZF vs Standard Gzip**: `Rsamtools::indexFa()` requires uncompressed FASTA or BGZF-compressed FASTA. Standard gzipped genomes are automatically stream-decompressed to the project `Reference/` directory during indexing.
- **Bundled R Binary**: Due to Windows installer size constraints (~500 MB+ for full R + Bioconductor binaries), the NSIS installer ships the lightweight Electron app + R engine modules and guides first-time Bioconductor setup into `%LOCALAPPDATA%\GenomeXtract\R-Library` with explicit user approval.

