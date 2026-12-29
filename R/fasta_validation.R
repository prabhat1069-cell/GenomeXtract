# fasta_validation.R - Streaming FASTA validation, GC calculation, duplicate & invalid base detection

gx_validate_fasta <- function(file_path, chunk_lines = 50000L) {
  t0 <- proc.time()[["elapsed"]]
  if (!file.exists(file_path)) {
    stop(paste("FASTA file does not exist:", file_path))
  }

  file_size <- as.numeric(file.info(file_path)$size)
  is_gz <- grepl("\\.gz$", file_path, ignore.case = TRUE)

  gx_progress(2, paste("Starting streaming validation of", basename(file_path)))

  records <- list()
  seen_ids <- new.env(hash = TRUE, parent = emptyenv())
  duplicate_ids <- character(0)
  invalid_records <- list()
  empty_records <- list()

  cur <- NULL
  total_bases <- 0
  total_gc <- 0

  flush_record <- function() {
    if (is.null(cur)) return()
    status <- "valid"
    msg <- NULL
    if (!nzchar(cur$seqId)) {
      status <- "invalid_chars"
      msg <- "Empty sequence identifier in FASTA header"
      invalid_records[[length(invalid_records) + 1L]] <<- list(
        seqId = paste0("record_", cur$recordIndex),
        recordIndex = cur$recordIndex,
        reason = msg
      )
    } else if (cur$length == 0) {
      status <- "empty"
      msg <- "Sequence record contains 0 bases"
      empty_records[[length(empty_records) + 1L]] <<- list(
        seqId = cur$seqId,
        recordIndex = cur$recordIndex
      )
    } else if (cur$invalidCount > 0) {
      status <- "invalid_chars"
      msg <- paste("Contains", cur$invalidCount, "non-IUPAC nucleotide character(s)")
      invalid_records[[length(invalid_records) + 1L]] <<- list(
        seqId = cur$seqId,
        recordIndex = cur$recordIndex,
        reason = msg
      )
    }

    if (nzchar(cur$seqId)) {
      if (exists(cur$seqId, envir = seen_ids, inherits = FALSE)) {
        duplicate_ids <<- unique(c(duplicate_ids, cur$seqId))
        status <- "duplicate"
        msg <- paste("Duplicate sequence identifier:", cur$seqId)
      } else {
        assign(cur$seqId, TRUE, envir = seen_ids)
      }
    }

    gc_pct <- if (cur$length > 0) round((cur$gcCount / cur$length) * 100, 3) else NULL
    total_bases <<- total_bases + cur$length
    total_gc <<- total_gc + cur$gcCount

    records[[length(records) + 1L]] <<- list(
      seqId = cur$seqId,
      header = cur$header,
      recordIndex = cur$recordIndex,
      length = cur$length,
      gcContent = gc_pct,
      nCount = cur$nCount,
      validationStatus = status,
      validationMessage = msg
    )
    cur <<- NULL
  }

  on_start <- function(sid, hdr, idx) {
    cur <<- list(
      seqId = sid,
      header = hdr,
      recordIndex = idx,
      length = 0,
      gcCount = 0,
      nCount = 0,
      invalidCount = 0
    )
  }

  on_chunk <- function(lines_vec) {
    # Remove any trailing spaces/CR
    cleaned <- gsub("[ \t\r]+", "", lines_vec)
    joined <- paste0(cleaned, collapse = "")
    len <- nchar(joined, type = "bytes")
    if (len == 0L) return()

    # Count G, C, N and check non-IUPAC characters efficiently using gsub/nchar
    # Standard IUPAC DNA characters: A C G T U R Y S W K M B D H V N -
    non_gc <- nchar(gsub("[GCgc]", "", joined), type = "bytes")
    gc_n <- len - non_gc

    non_n <- nchar(gsub("[Nn]", "", joined), type = "bytes")
    n_n <- len - non_n

    valid_only <- gsub("[^ACGTURYKMSWBDHVNacgturykmswbdhvn\\-]", "", joined)
    inv_n <- len - nchar(valid_only, type = "bytes")

    cur$length <<- cur$length + len
    cur$gcCount <<- cur$gcCount + gc_n
    cur$nCount <<- cur$nCount + n_n
    cur$invalidCount <<- cur$invalidCount + inv_n
  }

  # --- FIX: file-size-based progress so large genomes don't stall at 95% ---
  last_pct <- 2L
  bytes_per_line_est <- if (is_gz) 40 else 65  # gz lines compress ~40%; plain ~65 bytes avg
  on_prog <- function(lines_read, rec_idx, fsize) {
    # Estimate byte position from lines read; cap at file_size to avoid overshoot
    byte_pos <- min(as.numeric(fsize), as.numeric(lines_read) * bytes_per_line_est)
    file_pct <- if (fsize > 0) (byte_pos / as.numeric(fsize)) * 100 else 0
    # Map 0–100% file scan to 5–96% display (97–100 reserved for final flush/write)
    est <- as.integer(min(96L, 5L + round(file_pct * 0.91)))
    if (est > last_pct) {
      last_pct <<- est
      gx_progress(est, sprintf(
        "Scanned %s lines (%d records detected)...",
        format(lines_read, big.mark = ","), rec_idx
      ))
    }
  }

  stream_meta <- gx_stream_fasta(
    file_path = file_path,
    chunk_lines = as.integer(chunk_lines),
    on_record_start = on_start,
    on_seq_chunk = on_chunk,
    on_record_end = flush_record,
    progress_cb = on_prog
  )

  if (stream_meta$preHeaderNonEmptyLines > 0) {
    invalid_records[[length(invalid_records) + 1L]] <- list(
      seqId = "HEADERLESS_PREFIX",
      recordIndex = 0L,
      reason = paste(stream_meta$preHeaderNonEmptyLines, "non-empty line(s) found before first '>' header")
    )
  }

  overall_gc <- if (total_bases > 0) round((total_gc / total_bases) * 100, 3) else NULL

  val_status <- if (length(records) == 0 || length(invalid_records) > 0 || length(duplicate_ids) > 0) {
    "invalid"
  } else if (length(empty_records) > 0) {
    "warnings"
  } else {
    "valid"
  }

  gx_progress(100, sprintf("Validated %d records (%s bp).", length(records), format(total_bases, big.mark = ",")))
  dur_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)

  list(
    filePath = normalizePath(file_path, winslash = "\\", mustWork = FALSE),
    fileName = basename(file_path),
    fileSizeBytes = file_size,
    isCompressed = is_gz,
    recordCount = length(records),
    totalLength = total_bases,
    overallGcContent = overall_gc,
    duplicateIds = duplicate_ids,
    invalidRecords = invalid_records,
    emptyRecords = empty_records,
    validationStatus = val_status,
    records = records,
    durationMs = dur_ms
  )
}
