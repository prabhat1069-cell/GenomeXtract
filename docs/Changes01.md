Why Your Jobs Were Stuck / Failing & What Was Fixed

From your screenshot, there were three separate issues happening at the same time:

FASTA Validation looked stuck at 95% (3,050,000 lines (1 records detected)...)

Cause: fasta_validation.R and chromosome_splitter.R used a logarithmic formula (log1p(lines_read)) for progress, which hits 95% very early on a multi-GB genome (like Zea mays, which has tens of millions of lines) and stays at 95% for the rest of the scan. R was still working, not frozen.
Fix: Replaced log1p with a file-size-based progress estimator (byte_pos / file_size) in both fasta_validation.R and chromosome_splitter.R, and added a large-genome advisory in FastaManagerPage.tsx.

Runtime Install failed at 20% (Bioconductor version cannot be validated; no internet...)

Cause: BiocManager::version() and BiocManager::install() attempt an online check against Bioconductor's servers, which fails immediately if there is no internet access or a proxy/firewall blocks R's download client.
Fix: Updated runtime_detection.R to read the installed BiocManager version from its local DESCRIPTION file instead of making a network call, and updated dependency_check.R to pass site_repository = character(0), update = FALSE, ask = FALSE, checkBuilt = FALSE, increase timeout = 300, and handle per-package errors cleanly.

GFF3 Parsing failed immediately (Bioconductor package 'rtracklayer' is required...)

Cause: Because the Runtime Install failed, rtracklayer and the other 6 Bioconductor packages are not installed yet in your R environment (only jsonlite is installed).
Verification & Repackaging
tsc -p tsconfig.electron.json: EXIT 0
npm run build:renderer (vite build): EXIT 0
npm test (vitest run): 4/4 passed
Offline R checks (gx_detect_runtime(), gx_check_dependencies(), gx_validate_fasta()): passed
Rebuilt Windows packages in release/:
GenomeXtract Desktop 1.0.0.exe (portable)
GenomeXtract Desktop Setup 1.0.0.exe (installer)
Guide: How GenomeXtract Desktop Works & What Steps to Take
How the Architecture Works
Electron + React UI handles project management, SQLite metadata storage, file selection, and live job progress.
R Engine (Rscript.exe) does all biological computation in a separate background process, streaming progress updates (GX_PROGRESS:...) back to the Processing Jobs panel.
Base R vs. Bioconductor:
FASTA Validation and Chromosome Splitting use pure streaming R (fasta_streaming.R) and work offline without Bioconductor.
FASTA Indexing (.fai), GFF3 Parsing, Genome/Gene Explorer, and Sequence/Protein Extraction require Bioconductor (Biostrings, GenomicRanges, Rsamtools, rtracklayer, GenomicFeatures).
Step-by-Step Workflow to Run Your Maize (ZEAMaize) Genome

Launch the updated app

Run the newly packaged GenomeXtract Desktop 1.0.0.exe (or reinstall using GenomeXtract Desktop Setup 1.0.0.exe).

Install Bioconductor Packages (One-Time Setup)

Go to Runtime Manager in the sidebar.
Ensure you have an active internet connection (or specify a local CRAN/Bioconductor mirror folder if installing offline).
Click Install / Repair in Managed Library. This installs BiocManager, Biostrings, GenomicRanges, Rsamtools, rtracklayer, GenomicFeatures, and BiocParallel into %LOCALAPPDATA%\GenomeXtract\R-Library without modifying your system R.
Wait until status shows Ready (8/8 installed).
Tip: If your network blocks R's download.file, you can also install them directly in RStudio or an R terminal with BiocManager::install(c("Biostrings", "GenomicRanges", "Rsamtools", "rtracklayer", "GenomicFeatures", "BiocParallel")), and GenomeXtract will detect them automatically in Existing System R mode.

Create / Open Your Project

Go to Genome Projects and select (or create) ZEAMaize.

Import & Validate the Reference FASTA

Go to FASTA Manager.
Keep "Copy FASTA into project Reference/ folder" unchecked for 2+ GB genomes so it links the file in place without duplicating 2+ GB on disk.
Select your .fa / .fasta / .fa.gz file.
For a ~2.2 GB genome like Maize, streaming validation typically takes 5–20 minutes. Monitor progress in Processing Jobs — it will now advance smoothly from 5% to 96% based on scanned bytes, then 100% once all chromosomes are recorded.

Split Chromosomes & Generate .fai Index

Once FASTA validation completes, open Chromosome Splitter to export individual chromosome .fasta files (and optionally a ZIP + CSV summary).
Open Genome Indexing to create the .fai random-access index (if your FASTA is .gz, the app will decompress a working copy into Reference/ first so Rsamtools can index it).

Import & Validate GFF3 Annotations

Go to GFF3 Explorer, select your .gff3 / .gff3.gz file, and run Parse & Validate.
Check the FASTA vs. GFF3 Compatibility table to confirm chromosome IDs (1, chr1, NC_..., etc.) match between both files.

Explore Genes & Extract Sequences

Use Gene Explorer or Gene Structure Viewer to search/filter genes and inspect exon/intron/CDS models.
Open Sequence Extraction, choose your selection mode (selected genes, chromosome region, or transcript IDs), pick output types (Gene, Spliced Transcript, CDS, Protein), and click Run Extraction.
Download the resulting FASTA files and CSV/summary reports from Results & Downloads.
gff3 parsing stuck at 45%

Repackaging GenomeXtract Desktop (npm run package:win) with the vectorized GFF3 parser and transactional SQLite gene insert fixes. Waiting for the build to complete.

Everything is verified and repackaged cleanly. Let's give a concise, accurate summary to the user.### Fixed: GFF3 Parsing Stuck at 45%

Root Cause

In gff3_parser.R, right after reporting 45% (Parsed ... GFF3 features; building gene and transcript indexes...), the code looped element-by-element over every transcript, exon, and CDS feature calling parents_col[[idx]] on an S4 CharacterList (S4Vectors) and updating R environment hash tables one by one. On large plant genomes like Maize (1–2+ million GFF3 features), S4 [[ dispatch inside million-iteration R loops takes 15–30+ minutes with no progress updates between 45% and 75%.

What Was Changed
Vectorized GFF3 Indexing (gff3_parser.R)
Added gx_extract_parent_pairs() using S4Vectors::elementNROWS() + bulk unlist() + rep.int() (zero S4 [[ indexing in loops).
Replaced environment exists() / get() / assign() loops with vectorized match() and table().
Built the gene summary output as a data.frame instead of 40,000+ individual R lists for faster JSON serialization.
Added granular progress updates: 10% → 45% → 55% → 65% → 75% → 84% → 92% (RDS caching) → 100%.
Transactional SQLite Insert (database.ts)
Wrapped replaceGenes() in BEGIN TRANSACTION / COMMIT (with ROLLBACK on error) so inserting tens of thousands of Maize genes into SQLite is atomic and fast.
Verification & Repackaging
Rscript.exe test of gx_parse_gff3('tests/fixtures/sample_annotations.gff3') using the managed Bioconductor library (rtracklayer installed): passed (3 genes, 4 transcripts, 6 exons, 6 CDS, progress 10% → 45% → 55% → 65% → 75% → 84% → 100%).
tsc -p tsconfig.electron.json: EXIT 0.
vitest run: 4/4 tests passed.
Repackaged Windows binaries in release/:
GenomeXtract Desktop 1.0.0.exe
GenomeXtract Desktop Setup 1.0.0.exe