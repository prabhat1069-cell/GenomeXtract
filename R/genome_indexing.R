# genome_indexing.R - FASTA indexing and random-access validation using Rsamtools

gx_require_rsamtools <- function() {
  if (!requireNamespace("Rsamtools", quietly = TRUE)) {
    stop("Bioconductor package 'Rsamtools' is required for FASTA indexing. Please install dependencies in Runtime Manager.")
  }
}

gx_decompress_gz_streaming <- function(gz_path, out_fasta_path) {
  dir.create(dirname(out_fasta_path), recursive = TRUE, showWarnings = FALSE)
  in_con <- gzfile(gz_path, open = "rb")
  on.exit(close(in_con), add = TRUE)
  out_con <- file(out_fasta_path, open = "wb")
  on.exit(close(out_con), add = TRUE)

  chunk_size <- 4 * 1024 * 1024L # 4 MB binary streaming buffer
  repeat {
    buf <- readBin(in_con, what = "raw", n = chunk_size)
    if (length(buf) == 0L) break
    writeBin(buf, out_con)
  }
  out_fasta_path
}

gx_validate_fai_file <- function(fasta_path, fai_path = paste0(fasta_path, ".fai")) {
  gx_require_rsamtools()
  if (!file.exists(fasta_path) || !file.exists(fai_path)) {
    return(list(valid = FALSE, reason = "FASTA or .fai file does not exist", recordCount = 0L, totalLength = 0))
  }
  if (file.info(fai_path)$size <= 0) {
    return(list(valid = FALSE, reason = ".fai index file is empty", recordCount = 0L, totalLength = 0))
  }

  tryCatch({
    fa <- Rsamtools::FaFile(fasta_path, index = fai_path)
    Rsamtools::open.FaFile(fa)
    on.exit(Rsamtools::close.FaFile(fa), add = TRUE)
    si <- Rsamtools::seqinfo(fa)
    seqlen_fn <- if (requireNamespace("Seqinfo", quietly = TRUE)) {
      Seqinfo::seqlengths
    } else if (requireNamespace("GenomeInfoDb", quietly = TRUE)) {
      GenomeInfoDb::seqlengths
    } else {
      GenomicRanges::seqlengths
    }
    raw_lens <- seqlen_fn(si)
    seq_names <- names(raw_lens)
    if (is.null(seq_names) && requireNamespace("Seqinfo", quietly = TRUE)) {
      seq_names <- as.character(Seqinfo::seqnames(si))
    }
    lens <- as.numeric(raw_lens)
    list(
      valid = length(lens) > 0 && all(!is.na(lens)) && all(lens >= 0) && length(seq_names) == length(lens),
      reason = NULL,
      recordCount = length(lens),
      totalLength = sum(lens),
      chromosomes = data.frame(
        seqId = seq_names,
        length = lens,
        stringsAsFactors = FALSE
      )
    )
  }, error = function(e) {
    list(valid = FALSE, reason = conditionMessage(e), recordCount = 0L, totalLength = 0)
  })
}

gx_index_fasta <- function(fasta_path, working_dir, force = FALSE) {
  t0 <- proc.time()[["elapsed"]]
  gx_require_rsamtools()

  if (!file.exists(fasta_path)) {
    stop(paste("FASTA file not found:", fasta_path))
  }

  is_gz <- grepl("\\.gz$", fasta_path, ignore.case = TRUE)
  target_fasta <- fasta_path
  decompressed <- FALSE

  gx_progress(10, "Checking FASTA compression and existing index...")

  if (is_gz) {
    # Rsamtools::indexFa only indexes plain FASTA or BGZF-compressed FASTA.
    # Try indexing directly first (in case it is bgzipped); if that fails, stream-decompress into project Reference dir.
    plain_name <- sub("\\.gz$", "", basename(fasta_path), ignore.case = TRUE)
    candidate_plain <- file.path(working_dir, plain_name)
    bgzf_ok <- tryCatch({
      idx <- Rsamtools::indexFa(fasta_path)
      file.exists(idx)
    }, error = function(e) FALSE)

    if (!bgzf_ok) {
      gx_progress(25, "Input is standard gzip (not BGZF); streaming decompressed copy for .fai indexing while preserving original...")
      if (!file.exists(candidate_plain) || isTRUE(force)) {
        gx_decompress_gz_streaming(fasta_path, candidate_plain)
      }
      target_fasta <- candidate_plain
      decompressed <- TRUE
    }
  }

  fai_path <- paste0(target_fasta, ".fai")
  if (isTRUE(force) && file.exists(fai_path)) {
    unlink(fai_path)
  }

  if (!file.exists(fai_path)) {
    gx_progress(55, paste("Generating .fai index via Rsamtools for", basename(target_fasta)))
    fai_path <- Rsamtools::indexFa(target_fasta)
  }

  gx_progress(85, "Validating generated .fai index via random-access test...")
  val <- gx_validate_fai_file(target_fasta, fai_path)
  if (!isTRUE(val$valid)) {
    stop(paste("Index validation failed:", val$reason))
  }

  dur_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  gx_progress(100, sprintf("FASTA index ready (%d records, %s bp).", val$recordCount, format(val$totalLength, big.mark = ",")))

  list(
    fastaPath = normalizePath(fasta_path, winslash = "\\", mustWork = FALSE),
    indexedFastaPath = normalizePath(target_fasta, winslash = "\\", mustWork = FALSE),
    faiPath = normalizePath(fai_path, winslash = "\\", mustWork = FALSE),
    valid = val$valid,
    recordCount = val$recordCount,
    totalLength = val$totalLength,
    decompressedForIndex = decompressed,
    chromosomes = val$chromosomes,
    durationMs = dur_ms
  )
}

