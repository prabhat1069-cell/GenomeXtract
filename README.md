# GenomeXtract Desktop

**Windows-Based Genome Exploration, Chromosome Splitting & Gene Extraction Software**

GenomeXtract Desktop is a local-first bioinformatics desktop application built with **Electron**, **React + TypeScript**, **SQLite**, and an **R / Bioconductor** processing engine (`Biostrings`, `GenomicRanges`, `Rsamtools`, `rtracklayer`, `GenomicFeatures`, `BiocParallel`).

## Key Capabilities
- **Strict Data Authenticity**: Zero preloaded sample datasets or fabricated metrics; all statistics reflect imported user genomes.
- **Large-Genome Streaming**: Record-wise streaming FASTA validation and chromosome-wise splitting for multi-GB reference genomes (2.2 GB+), supporting `.fa`, `.fasta`, `.fna`, `.fa.gz`, `.fasta.gz`.
- **Rsamtools `.fai` Indexing**: Direct random-access nucleotide extraction without loading whole genomes into memory.
- **GFF3 Parsing & Compatibility Validation**: Seqid comparison, coordinate bounds checks, parent-child Gene → Transcript → Exon/CDS hierarchy, and graphical Gene Structure Viewer.
- **Biologically Accurate Extraction**: 1-based inclusive coordinates, `-` strand reverse complementation, 5'→3' exon ordering, GFF3 CDS `phase` trimming, incomplete CDS reporting, and genetic-code protein translation.
- **Flexible R Runtime Management**: Supports Mode A (Existing Windows R) and Mode B (Isolated Managed Library) without modifying system R silently.
- **Optional Cloud Backup**: Offline-first; supports Local/Network Vault or S3-compatible HTTPS storage with encrypted credentials (`safeStorage`) and explicit opt-in for raw FASTA uploads.

## Quick Start (Development)
1. Install Node dependencies: `npm install`
2. Run in Electron dev mode: `npm run dev`
3. Build production bundles: `npm run build`
4. Run automated tests: `npm test`
5. Build Windows NSIS installer & portable executable: `npm run package:win`

See [docs/R_RUNTIME_SETUP.md](docs/R_RUNTIME_SETUP.md), [docs/USER_MANUAL.md](docs/USER_MANUAL.md), and [docs/IPC_API.md](docs/IPC_API.md) for full details.

