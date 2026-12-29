# chromosome_splitter.R - Streaming chromosome-wise FASTA splitter with integrity verification

gx_safe_filename <- function(seq_id, used_names_env) {
  base <- gsub("[^A-Za-z0-9._-]", "_", seq_id)
  if (!nzchar(base)) base <- "record"
  cand <- base
  idx <- 2L
  while (exists(cand, envir = used_names_env, inherits = FALSE)) {
    cand <- paste0(base, "_", idx)
    idx <- idx + 1L
  }
  assign(cand, TRUE, envir = used_names_env)
  paste0(cand, ".fasta")
}

gx_split_chromosomes <- function(fasta_path,
                                 output_dir,
                                 reports_dir,
                                 selected_seq_ids = NULL,
                                 chunk_lines = 50000L) {
  t0 <- proc.time()[["elapsed"]]
  if (!file.exists(fasta_path)) {
    stop(paste("Input FASTA not found:", fasta_path))
  }

  dir.create(output_dir, recursive = TRUE, showWarnings = FALSE)
  dir.create(reports_dir, recursive = TRUE, showWarnings = FALSE)

  gx_progress(3, "Preparing chromosome splitting stream...")

  file_size    <- as.numeric(file.info(fasta_path)$size)
  is_gz        <- grepl("\\.gz$", fasta_path, ignore.case = TRUE)
  bytes_per_line_est <- if (is_gz) 40 else 65

  select_all   <- is.null(selected_seq_ids) || length(selected_seq_ids) == 0L
  selected_set <- new.env(hash = TRUE, parent = emptyenv())
  if (!select_all) {
    for (sid in as.character(selected_seq_ids)) assign(sid, TRUE, envir = selected_set)
  }

  used_filenames <- new.env(hash = TRUE, parent = emptyenv())
  split_records  <- list()

  active_con  <- NULL
  active_meta <- NULL

  close_active <- function() {
    if (!is.null(active_con)) {
      close(active_con)
      active_con <<- NULL
    }
    if (!is.null(active_meta)) {
      split_records[[length(split_records) + 1L]] <<- active_meta
      active_meta <<- NULL
    }
  }

  on_start <- function(sid, hdr, idx) {
    close_active()
    include <- select_all || (nzchar(sid) && exists(sid, envir = selected_set, inherits = FALSE))
    if (!include) {
      active_meta <<- NULL
      return()
    }
    fname   <- gx_safe_filename(sid, used_filenames)
    out_path <- file.path(output_dir, fname)
    con <- file(out_path, open = "wt")
    writeLines(paste0(">", hdr), con = con)
    active_con  <<- con
    active_meta <<- list(
      seqId          = sid,
      header         = hdr,
      recordIndex    = idx,
      filePath       = normalizePath(out_path, winslash = "\\", mustWork = FALSE),
      expectedLength = 0,
      gcCount        = 0
    )
  }

  on_chunk <- function(lines_vec) {
    if (is.null(active_con) || is.null(active_meta)) return()
    # Preserve exact sequence lines while stripping CR
    clean_lines <- gsub("\r$", "", lines_vec)
    writeLines(clean_lines, con = active_con)
    joined  <- paste0(gsub("[ \t]+", "", clean_lines), collapse = "")
    len     <- nchar(joined, type = "bytes")
    non_gc  <- nchar(gsub("[GCgc]", "", joined), type = "bytes")
    active_meta$expectedLength <<- active_meta$expectedLength + len
    active_meta$gcCount        <<- active_meta$gcCount + (len - non_gc)
  }

  # --- FIX: file-size-based progress so multi-GB genomes show smooth progress ---
  last_split_pct <- 3L
  on_prog <- function(lines_read, rec_idx, fsize) {
    byte_pos <- min(as.numeric(fsize), as.numeric(lines_read) * bytes_per_line_est)
    file_pct <- if (fsize > 0) (byte_pos / as.numeric(fsize)) * 100 else 0
    # Map 0–100% file scan to 5–75% display (76–100 reserved for verification + reporting)
    est <- as.integer(min(75L, 5L + round(file_pct * 0.70)))
    if (est > last_split_pct) {
      last_split_pct <<- est
      gx_progress(est, sprintf(
        "Streaming split: %d chromosomes written, %s lines scanned...",
        rec_idx, format(lines_read, big.mark = ",")
      ))
    }
  }

  tryCatch({
    gx_stream_fasta(
      file_path      = fasta_path,
      chunk_lines    = as.integer(chunk_lines),
      on_record_start = on_start,
      on_seq_chunk   = on_chunk,
      on_record_end  = close_active,
      progress_cb    = on_prog
    )
  }, finally = {
    close_active()
  })

  gx_progress(78, sprintf("Verifying %d split chromosome FASTA files...", length(split_records)))

  # Output integrity verification: verify record count == 1 and exact nucleotide length
  verified_files <- list()
  failed_count   <- 0L
  total_n        <- length(split_records)

  for (i in seq_along(split_records)) {
    rec        <- split_records[[i]]
    v_con      <- file(rec$filePath, open = "rt")
    obs_headers <- 0L
    obs_len    <- 0
    tryCatch({
      repeat {
        v_lines <- readLines(v_con, n = 50000L, warn = FALSE)
        if (length(v_lines) == 0L) break
        h_mask  <- startsWith(v_lines, ">")
        obs_headers <- obs_headers + sum(h_mask)
        seq_lines <- v_lines[!h_mask]
        if (length(seq_lines) > 0L) {
          obs_len <- obs_len + sum(nchar(gsub("[ \t\r]+", "", seq_lines), type = "bytes"))
        }
      }
    }, finally = {
      close(v_con)
    })

    ok <- (obs_headers == 1L) && (obs_len == rec$expectedLength) && file.exists(rec$filePath)
    if (!ok) failed_count <- failed_count + 1L
    fsize  <- as.numeric(file.info(rec$filePath)$size)
    gc_pct <- if (obs_len > 0) round((rec$gcCount / obs_len) * 100, 3) else 0

    verified_files[[i]] <- list(
      seqId          = rec$seqId,
      recordIndex    = rec$recordIndex,
      filePath       = rec$filePath,
      sizeBytes      = fsize,
      length         = obs_len,
      expectedLength = rec$expectedLength,
      gcContent      = gc_pct,
      verified       = ok
    )

    if (i %% max(1L, floor(total_n / 10L)) == 0L || i == total_n) {
      gx_progress(78L + round((i / max(1L, total_n)) * 18L),
                  sprintf("Verified %d/%d chromosome files", i, total_n))
    }
  }

  # Write Reports/chromosome_summary.csv and Reports/splitting_report.txt
  summary_csv_path <- file.path(reports_dir, "chromosome_summary.csv")
  report_txt_path  <- file.path(reports_dir, "splitting_report.txt")

  csv_df <- data.frame(
    seq_id         = vapply(verified_files, function(x) x$seqId,          character(1)),
    record_index   = vapply(verified_files, function(x) x$recordIndex,     integer(1)),
    length_bp      = vapply(verified_files, function(x) x$length,          numeric(1)),
    gc_percent     = vapply(verified_files, function(x) x$gcContent,       numeric(1)),
    file_size_bytes = vapply(verified_files, function(x) x$sizeBytes,      numeric(1)),
    verified       = vapply(verified_files, function(x) x$verified,        logical(1)),
    output_file    = vapply(verified_files, function(x) x$filePath,        character(1)),
    stringsAsFactors = FALSE
  )
  utils::write.csv(csv_df, file = summary_csv_path, row.names = FALSE)

  dur_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  report_lines <- c(
    "GenomeXtract Desktop - Chromosome Splitting Report",
    paste("Generated:", format(Sys.time(), "%Y-%m-%d %H:%M:%S %Z")),
    paste("Source FASTA:", fasta_path),
    paste("Output Directory:", output_dir),
    paste("Total Split Chromosomes:", length(verified_files)),
    paste("Failed Verifications:", failed_count),
    paste("Total Bases Split:", format(sum(csv_df$length_bp), big.mark = ",")),
    paste("Duration (ms):", dur_ms),
    "",
    "Per-Chromosome Verification Summary:",
    paste(sprintf("%-25s %12s bp  %6.2f%% GC  [%s]  %s",
                  csv_df$seq_id,
                  format(csv_df$length_bp, big.mark = ","),
                  csv_df$gc_percent,
                  ifelse(csv_df$verified, "VERIFIED", "FAILED"),
                  basename(csv_df$output_file)),
          collapse = "\n")
  )
  writeLines(report_lines, con = report_txt_path)

  gx_progress(100, sprintf("Split and verified %d chromosome FASTA file(s).", length(verified_files)))

  list(
    outputDir      = normalizePath(output_dir,      winslash = "\\", mustWork = FALSE),
    reportsDir     = normalizePath(reports_dir,     winslash = "\\", mustWork = FALSE),
    summaryCsvPath = normalizePath(summary_csv_path, winslash = "\\", mustWork = FALSE),
    reportTxtPath  = normalizePath(report_txt_path,  winslash = "\\", mustWork = FALSE),
    splitFiles     = verified_files,
    totalSplit     = length(verified_files),
    failedCount    = failed_count,
    durationMs     = dur_ms
  )
}
