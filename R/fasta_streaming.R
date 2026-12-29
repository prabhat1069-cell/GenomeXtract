# fasta_streaming.R - Memory-safe streaming FASTA parser for multi-GB genomes (.fa, .fasta, .fna, .gz)

gx_open_fasta_connection <- function(file_path) {
  if (!file.exists(file_path)) {
    stop(paste("FASTA file not found:", file_path))
  }
  is_gz <- grepl("\\.gz$", file_path, ignore.case = TRUE)
  if (is_gz) {
    gzfile(file_path, open = "rt")
  } else {
    file(file_path, open = "rt")
  }
}

gx_extract_seqid <- function(header_line) {
  clean <- sub("^>", "", trimws(header_line))
  if (!nzchar(clean)) return("")
  # First whitespace-delimited token is the canonical sequence ID
  strsplit(clean, "[ \t]+")[[1]][1]
}

# Streams a FASTA file in line chunks without loading entire sequences into RAM.
# Calls on_record_start(seq_id, full_header, record_index),
#       on_seq_chunk(seq_lines_char_vec),
#       on_record_end()
gx_stream_fasta <- function(file_path,
                            chunk_lines = 50000L,
                            on_record_start = NULL,
                            on_seq_chunk = NULL,
                            on_record_end = NULL,
                            progress_cb = NULL) {
  file_size <- file.info(file_path)$size
  con <- gx_open_fasta_connection(file_path)
  on.exit(close(con), add = TRUE)

  record_index <- 0L
  in_record <- FALSE
  lines_read <- 0L
  pre_header_nonempty <- 0L

  repeat {
    lines <- readLines(con, n = chunk_lines, warn = FALSE)
    if (length(lines) == 0L) break
    lines_read <- lines_read + length(lines)

    header_idx <- which(startsWith(lines, ">"))

    if (length(header_idx) == 0L) {
      # Entire chunk belongs to current record (or invalid leading lines)
      non_empty <- lines[nzchar(trimws(lines))]
      if (length(non_empty) > 0L) {
        if (!in_record) {
          pre_header_nonempty <- pre_header_nonempty + length(non_empty)
        } else if (!is.null(on_seq_chunk)) {
          on_seq_chunk(non_empty)
        }
      }
    } else {
      cursor <- 1L
      for (h_pos in header_idx) {
        if (h_pos > cursor) {
          seg <- lines[cursor:(h_pos - 1L)]
          seg <- seg[nzchar(trimws(seg))]
          if (length(seg) > 0L) {
            if (!in_record) {
              pre_header_nonempty <- pre_header_nonempty + length(seg)
            } else if (!is.null(on_seq_chunk)) {
              on_seq_chunk(seg)
            }
          }
        }
        if (in_record && !is.null(on_record_end)) {
          on_record_end()
        }
        record_index <- record_index + 1L
        in_record <- TRUE
        hdr <- sub("^>", "", lines[[h_pos]])
        sid <- gx_extract_seqid(lines[[h_pos]])
        if (!is.null(on_record_start)) {
          on_record_start(sid, hdr, record_index)
        }
        cursor <- h_pos + 1L
      }
      if (cursor <= length(lines)) {
        tail_seg <- lines[cursor:length(lines)]
        tail_seg <- tail_seg[nzchar(trimws(tail_seg))]
        if (length(tail_seg) > 0L && in_record && !is.null(on_seq_chunk)) {
          on_seq_chunk(tail_seg)
        }
      }
    }

    if (!is.null(progress_cb)) {
      progress_cb(lines_read, record_index, file_size)
    }
  }

  if (in_record && !is.null(on_record_end)) {
    on_record_end()
  }

  list(
    recordCount = record_index,
    linesRead = lines_read,
    preHeaderNonEmptyLines = pre_header_nonempty
  )
}

