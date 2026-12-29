# cli_runner.R - Structured JSON job entrypoint for GenomeXtract Desktop Electron IPC

args <- commandArgs(trailingOnly = TRUE)

if (length(args) < 2L) {
  stop("Usage: Rscript cli_runner.R <request_json_path> <response_json_path> [r_dir] [managed_lib_dir]")
}

req_path <- args[[1]]
res_path <- args[[2]]
r_dir <- if (length(args) >= 3L && nzchar(args[[3]])) args[[3]] else dirname(req_path)
managed_lib <- if (length(args) >= 4L && nzchar(args[[4]])) args[[4]] else NULL

if (!is.null(managed_lib) && nzchar(managed_lib)) {
  dir.create(managed_lib, recursive = TRUE, showWarnings = FALSE)
  .libPaths(unique(c(normalizePath(managed_lib, winslash = "/", mustWork = FALSE), .libPaths())))
}

# Source all R engine modules cleanly
module_files <- c(
  "logging.R",
  "runtime_detection.R",
  "dependency_check.R",
  "fasta_streaming.R",
  "fasta_validation.R",
  "chromosome_detection.R",
  "chromosome_splitter.R",
  "genome_indexing.R",
  "gff3_parser.R",
  "annotation_validation.R",
  "annotation_hierarchy.R",
  "genome_explorer.R",
  "gene_extraction.R",
  "transcript_extraction.R",
  "cds_extraction.R",
  "protein_translation.R",
  "feature_extraction.R",
  "report_generation.R",
  "batch_processing.R"
)

for (mf in module_files) {
  source(file.path(r_dir, mf), local = FALSE)
}

if (!requireNamespace("jsonlite", quietly = TRUE)) {
  req_raw <- paste(readLines(req_path, warn = FALSE), collapse = "\n")
  if (grepl('"action"\\s*:\\s*"install_dependencies"', req_raw)) {
    boot_lib <- if (!is.null(managed_lib) && nzchar(managed_lib)) managed_lib else Sys.getenv("R_LIBS_USER")
    if (!nzchar(boot_lib)) boot_lib <- .libPaths()[1]
    dir.create(boot_lib, recursive = TRUE, showWarnings = FALSE)
    .libPaths(unique(c(normalizePath(boot_lib, winslash = "/", mustWork = FALSE), .libPaths())))
    options(repos = c(CRAN = "https://cloud.r-project.org"))
    utils::install.packages("jsonlite", lib = boot_lib, quiet = TRUE)
  }
}

if (!requireNamespace("jsonlite", quietly = TRUE)) {
  stop("CRAN package 'jsonlite' is required by GenomeXtract R runner.")
}

req <- jsonlite::fromJSON(req_path, simplifyVector = TRUE)
if (!is.null(req$logPath)) {
  gx_init_logger(req$logPath)
}

write_response <- function(ok, data = NULL, error_msg = NULL) {
  dir.create(dirname(res_path), recursive = TRUE, showWarnings = FALSE)
  payload <- list(
    ok = isTRUE(ok),
    action = req$action,
    timestamp = format(Sys.time(), "%Y-%m-%dT%H:%M:%OS3Z", tz = "UTC"),
    data = data,
    error = error_msg
  )
  json_text <- jsonlite::toJSON(payload, auto_unbox = TRUE, null = "null", pretty = TRUE)
  writeLines(json_text, con = res_path)
}

tryCatch({
  p <- req$params
  gx_log("INFO", paste("Executing action:", req$action))

  result <- switch(
    req$action,
    "runtime_check" = gx_check_dependencies(
      managed_lib_dir = p$managedLibDir,
      mode = if (is.null(p$mode)) "existing" else p$mode
    ),
    "install_dependencies" = gx_install_dependencies(
      target_lib_dir = p$targetLibDir,
      packages = p$packages,
      local_repo = p$localRepo
    ),
    "validate_fasta" = gx_validate_fasta(
      file_path = p$fastaPath,
      chunk_lines = if (is.null(p$chunkLines)) 50000L else as.integer(p$chunkLines)
    ),
    "detect_chromosomes" = gx_detect_chromosomes(
      file_path = p$fastaPath,
      chunk_lines = if (is.null(p$chunkLines)) 50000L else as.integer(p$chunkLines)
    ),
    "split_chromosomes" = gx_split_chromosomes(
      fasta_path = p$fastaPath,
      output_dir = p$outputDir,
      reports_dir = p$reportsDir,
      selected_seq_ids = p$selectedSeqIds,
      chunk_lines = if (is.null(p$chunkLines)) 50000L else as.integer(p$chunkLines)
    ),
    "index_fasta" = gx_index_fasta(
      fasta_path = p$fastaPath,
      working_dir = p$workingDir,
      force = isTRUE(p$force)
    ),
    "validate_fai" = gx_validate_fai_file(
      fasta_path = p$fastaPath,
      fai_path = p$faiPath
    ),
    "parse_gff3" = gx_parse_gff3(
      gff3_path = p$gff3Path,
      cache_dir = p$cacheDir
    ),
    "validate_annotations" = gx_validate_annotations(
      gff3_path = p$gff3Path,
      fasta_chromosomes_df = if (is.null(p$chromosomes)) NULL else as.data.frame(p$chromosomes, stringsAsFactors = FALSE)
    ),
    "gene_hierarchy" = gx_get_gene_hierarchy(
      gff3_path = p$gff3Path,
      gene_id = p$geneId,
      cache_dir = p$cacheDir
    ),
    "explore_chromosome" = gx_explore_chromosome_region(
      gff3_path = p$gff3Path,
      seq_id = p$seqId,
      chrom_length = as.numeric(p$chromLength),
      region_start = if (is.null(p$regionStart)) 1L else as.integer(p$regionStart),
      region_end = if (is.null(p$regionEnd)) NULL else as.integer(p$regionEnd),
      bins = if (is.null(p$bins)) 40L else as.integer(p$bins),
      cache_dir = p$cacheDir
    ),
    "extract_sequences" = gx_run_batch_extraction(
      fasta_path = p$fastaPath,
      gff3_path = p$gff3Path,
      output_dir = p$outputDir,
      project_name = if (is.null(p$projectName)) "GenomeProject" else p$projectName,
      assembly_version = if (is.null(p$assemblyVersion)) "" else p$assemblyVersion,
      selection_mode = p$selectionMode,
      gene_ids = p$geneIds,
      transcript_ids = p$transcriptIds,
      chromosome = p$chromosome,
      region_start = p$regionStart,
      region_end = p$regionEnd,
      extract_types = p$extractTypes,
      genetic_code = if (is.null(p$geneticCode)) 1L else as.integer(p$geneticCode),
      require_complete_cds = if (is.null(p$requireCompleteCds)) TRUE else isTRUE(p$requireCompleteCds),
      include_header_meta = if (is.null(p$includeHeaderMeta)) TRUE else isTRUE(p$includeHeaderMeta),
      upstream_bp = if (is.null(p$upstreamBp)) 2000L else as.integer(p$upstreamBp),
      downstream_bp = if (is.null(p$downstreamBp)) 2000L else as.integer(p$downstreamBp),
      promoter_bp = if (is.null(p$promoterBp)) 2000L else as.integer(p$promoterBp),
      make_zip = isTRUE(p$makeZip),
      cache_dir = p$cacheDir,
      index_working_dir = if (is.null(p$indexWorkingDir)) dirname(p$fastaPath) else p$indexWorkingDir
    ),
    stop(paste("Unknown R action:", req$action))
  )

  gx_log("INFO", paste("Completed action:", req$action))
  write_response(TRUE, data = result, error_msg = NULL)
}, error = function(e) {
  msg <- conditionMessage(e)
  gx_log("ERROR", msg)
  write_response(FALSE, data = NULL, error_msg = msg)
  quit(save = "no", status = 1L)
})

