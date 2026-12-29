# protein_translation.R - Biologically validated CDS-to-protein translation

gx_translate_cds <- function(cds_result,
                             genetic_code = 1L,
                             require_complete_cds = TRUE,
                             include_header_meta = TRUE,
                             upstream_bp = 2000L,
                             downstream_bp = 2000L) {
  gx_require_extraction_pkgs()
  cds_seqs <- cds_result$sequences
  valid_flags <- cds_result$validForTranslation
  cds_records <- cds_result$records

  # Keep only records that actually yielded a CDS sequence
  seq_records <- Filter(function(r) r$length > 0L, cds_records)

  if (length(cds_seqs) == 0L) {
    return(list(
      sequences = Biostrings::AAStringSet(),
      records = list(),
      warnings = character(0)
    ))
  }

  gcode <- Biostrings::getGeneticCode(as.character(genetic_code))
  aa_list <- list()
  headers <- character(0)
  out_records <- list()
  warnings <- character(0)

  for (i in seq_along(cds_seqs)) {
    rec <- seq_records[[i]]
    dna <- cds_seqs[[i]]
    len_bp <- Biostrings::nchar(dna)

    if (isTRUE(require_complete_cds) && !isTRUE(valid_flags[i])) {
      msg <- sprintf("Protein skipped for %s: incomplete CDS (%d bp, not divisible by 3).", rec$featureId, len_bp)
      warnings <- c(warnings, msg)
      out_records[[length(out_records) + 1L]] <- list(
        featureId = rec$featureId, featureName = rec$featureName, geneId = rec$geneId,
        type = "protein", seqId = rec$seqId, start = rec$start, end = rec$end,
        strand = rec$strand, length = 0L, status = "failed", warning = msg
      )
      next
    }

    usable_len <- floor(len_bp / 3L) * 3L
    if (usable_len < 3L) {
      msg <- sprintf("Protein skipped for %s: CDS shorter than 1 codon (%d bp).", rec$featureId, len_bp)
      warnings <- c(warnings, msg)
      out_records[[length(out_records) + 1L]] <- list(
        featureId = rec$featureId, featureName = rec$featureName, geneId = rec$geneId,
        type = "protein", seqId = rec$seqId, start = rec$start, end = rec$end,
        strand = rec$strand, length = 0L, status = "failed", warning = msg
      )
      next
    }

    trimmed_dna <- if (usable_len < len_bp) Biostrings::subseq(dna, 1L, usable_len) else dna
    aa_seq <- Biostrings::translate(trimmed_dna, genetic.code = gcode, if.fuzzy.codon = "X")
    aa_str <- as.character(aa_seq)

    # Strip terminal stop codon '*' if present at the very end, while checking for premature internal '*'
    has_terminal_stop <- endsWith(aa_str, "*")
    body_str <- if (has_terminal_stop) substr(aa_str, 1L, nchar(aa_str) - 1L) else aa_str
    internal_stops <- gregexpr("\\*", body_str)[[1]]
    n_internal <- if (length(internal_stops) == 1L && internal_stops[1] == -1L) 0L else length(internal_stops)

    warn_msg <- NULL
    if (n_internal > 0L) {
      warn_msg <- sprintf("Translated protein for %s contains %d internal stop codon(s)", rec$featureId, n_internal)
      warnings <- c(warnings, warn_msg)
    }
    if (usable_len < len_bp) {
      w2 <- sprintf("Truncated %d trailing incomplete base(s) during translation", len_bp - usable_len)
      warn_msg <- if (is.null(warn_msg)) w2 else paste(warn_msg, w2, sep = "; ")
    }

    final_aa <- Biostrings::AAString(body_str)
    hdr <- if (isTRUE(include_header_meta)) {
      sprintf("%s gene=%s loc=%s:%d-%d(%s) type=protein length_aa=%d genetic_code=%s upstream=%dbp downstream=%dbp%s",
              rec$featureId, rec$geneId, rec$seqId, rec$start, rec$end, rec$strand,
              Biostrings::nchar(final_aa), as.character(genetic_code),
              as.integer(upstream_bp), as.integer(downstream_bp),
              if (n_internal > 0L) paste0(" internal_stops=", n_internal) else "")
    } else {
      rec$featureId
    }

    aa_list[[length(aa_list) + 1L]] <- final_aa
    headers <- c(headers, hdr)
    out_records[[length(out_records) + 1L]] <- list(
      featureId = rec$featureId,
      featureName = rec$featureName,
      geneId = rec$geneId,
      type = "protein",
      seqId = rec$seqId,
      start = rec$start,
      end = rec$end,
      strand = rec$strand,
      length = as.integer(Biostrings::nchar(final_aa)),
      internalStops = n_internal,
      status = if (n_internal > 0L) "warning" else "success",
      warning = warn_msg
    )
  }

  aa_set <- if (length(aa_list) > 0L) {
    as_set <- Biostrings::AAStringSet(aa_list)
    names(as_set) <- headers
    as_set
  } else {
    Biostrings::AAStringSet()
  }

  list(sequences = aa_set, records = out_records, warnings = warnings)
}

