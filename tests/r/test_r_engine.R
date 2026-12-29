# test_r_engine.R - Comprehensive R Engine Test Runner
args <- commandArgs(trailingOnly = FALSE)
script_path <- sub("--file=", "", args[grep("--file=", args)][1])
repo_root <- normalizePath(file.path(dirname(script_path), "..", ".."), winslash = "/")
r_dir <- file.path(repo_root, "R")

for (mf in c(
  "logging.R", "runtime_detection.R", "dependency_check.R",
  "fasta_streaming.R", "fasta_validation.R", "chromosome_detection.R",
  "chromosome_splitter.R", "genome_indexing.R", "gff3_parser.R",
  "annotation_validation.R", "annotation_hierarchy.R", "genome_explorer.R",
  "gene_extraction.R", "transcript_extraction.R", "cds_extraction.R",
  "protein_translation.R", "feature_extraction.R", "report_generation.R", "batch_processing.R"
)) {
  source(file.path(r_dir, mf))
}

fasta_path <- file.path(repo_root, "tests", "fixtures", "sample_genome.fasta")
gff3_path <- file.path(repo_root, "tests", "fixtures", "sample_annotations.gff3")

cat("=== 1. Runtime & Dependency Check ===\n")
rt <- gx_check_dependencies()
cat(sprintf("R %s detected at %s | Status: %s | Installed: %d\n",
            rt$runtime$rVersion, rt$runtime$rExecutablePath, rt$status, rt$installedCount))

cat("=== 2. Streaming FASTA Validation ===\n")
fv <- gx_validate_fasta(fasta_path, chunk_lines = 4L)
stopifnot(fv$recordCount == 4L)
stopifnot(fv$validationStatus == "valid")
cat(sprintf("Validated %d records (%d bp, GC=%.2f%%)\n", fv$recordCount, fv$totalLength, fv$overallGcContent))

cat("=== 3. Chromosome Splitting & Verification ===\n")
tmp_out <- tempfile("gx_r_split_")
sp <- gx_split_chromosomes(fasta_path, file.path(tmp_out, "FASTA_Chromosomes"), file.path(tmp_out, "Reports"))
stopifnot(sp$totalSplit == 4L, sp$failedCount == 0L)
cat(sprintf("Split and verified %d chromosomes.\n", sp$totalSplit))

if (rt$status == "ready") {
  cat("=== 4. Bioconductor Indexing, GFF3, & Sequence Extraction ===\n")
  idx <- gx_index_fasta(fasta_path, tmp_out)
  stopifnot(idx$valid)
  gff <- gx_parse_gff3(gff3_path)
  stopifnot(gff$geneCount == 3L)
  ext_dir <- file.path(tmp_out, "GeneSeqR_output")
  ext <- gx_run_batch_extraction(
    fasta_path = fasta_path,
    gff3_path = gff3_path,
    output_dir = ext_dir,
    project_name = "RTest",
    assembly_version = "v1",
    selection_mode = "genes",
    gene_ids = c("GENE001", "GENE002", "GENE003", "MISSING_GENE"),
    extract_types = c("gene", "transcript", "cds", "protein", "flanks", "promoter", "exon", "intron", "utr"),
    require_complete_cds = TRUE,
    upstream_bp = 2000L,
    downstream_bp = 2000L,
    promoter_bp = 2000L,
    make_zip = TRUE
  )
  stopifnot(
    file.exists(file.path(ext_dir, "01_Gene_Sequences", "gene_body.fasta")),
    file.exists(file.path(ext_dir, "01_Gene_Sequences", "gene_with_upstream_2kb.fasta")),
    file.exists(file.path(ext_dir, "01_Gene_Sequences", "gene_with_flanks.fasta")),
    file.exists(file.path(ext_dir, "02_Feature_Sequences", "exons.fasta")),
    file.exists(file.path(ext_dir, "02_Feature_Sequences", "CDS.fasta")),
    file.exists(file.path(ext_dir, "03_Gene_Coordinates", "gene_coordinates.csv")),
    file.exists(file.path(ext_dir, "03_Gene_Coordinates", "gene_coordinates.xlsx")),
    file.exists(file.path(ext_dir, "04_Feature_Coordinates", "feature_coordinates.csv")),
    file.exists(file.path(ext_dir, "04_Feature_Coordinates", "feature_coordinates.xlsx")),
    file.exists(file.path(ext_dir, "05_QC", "annotation_QC.csv")),
    file.exists(file.path(ext_dir, "05_QC", "extraction_QC.csv")),
    file.exists(file.path(ext_dir, "05_QC", "warnings.csv")),
    file.exists(file.path(ext_dir, "05_QC", "qc_summary.txt")),
    file.exists(file.path(ext_dir, "README.txt")),
    file.exists(file.path(ext_dir, "run_metadata.txt")),
    !is.null(ext$zipArchivePath) && file.exists(ext$zipArchivePath)
  )
  cat(sprintf("Extracted: genes=%d, tx=%d, cds=%d, prot=%d | ZIP=%s\n",
              ext$extractedGenesCount, ext$extractedTranscriptsCount, ext$cdsCount, ext$proteinCount, ext$zipArchivePath))
} else {
  cat("Bioconductor packages not installed in active R environment; skipping Bioconductor extraction test.\n")
}

unlink(tmp_out, recursive = TRUE)
cat("ALL EXECUTED R TESTS PASSED.\n")

