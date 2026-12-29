# cds_extraction.R - Coding sequence reconstruction with 5'->3' exon ordering and GFF3 phase handling

gx_extract_cds_from_gr <- function(fa_ctx,
                                   gr_all,
                                   target_tx_indices,
                                   require_complete_cds = TRUE,
                                   include_header_meta = TRUE,
                                   upstream_bp = 2000L,
                                   downstream_bp = 2000L) {
  fa <- fa_ctx$fa
  seq_lens <- fa_ctx$seqlengths

  mc <- S4Vectors::mcols(gr_all)
  types <- tolower(as.character(mc$type))
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_all))
  names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep("", length(gr_all))
  parents_col <- if ("Parent" %in% colnames(mc)) mc$Parent else vector("list", length(gr_all))
  phases_col <- if ("phase" %in% colnames(mc)) as.integer(mc$phase) else rep(0L, length(gr_all))

  cds_idx <- which(types == "cds")
  cds_gr <- gr_all[cds_idx]
  cds_phases <- phases_col[cds_idx]
  cds_phases[is.na(cds_phases)] <- 0L

  # Vectorized transcript -> CDS row lookup (only for target_tx_indices)
  target_tids <- ifelse(!is.na(ids[target_tx_indices]) & nzchar(ids[target_tx_indices]),
                        ids[target_tx_indices], paste0("tx_", target_tx_indices))
  cds_pairs <- gx_extract_parent_pairs(parents_col, cds_idx)
  keep_cp <- cds_pairs$parentId %in% target_tids
  tx_to_cds <- if (any(keep_cp)) {
    split(match(cds_pairs$featIdx[keep_cp], cds_idx), cds_pairs$parentId[keep_cp])
  } else {
    list()
  }

  seqs <- list()
  headers <- character(0)
  records <- list()
  warnings <- character(0)
  valid_for_translation <- logical(0)

  for (ti in target_tx_indices) {
    tid <- if (!is.na(ids[ti]) && nzchar(ids[ti])) ids[ti] else paste0("tx_", ti)
    tname <- if (!is.na(names_col[ti]) && nzchar(names_col[ti])) names_col[ti] else tid
    pars <- gx_all_parents(parents_col[[ti]])
    parent_gene <- if (length(pars) > 0L) pars[1] else ""
    t_seqid <- as.character(GenomicRanges::seqnames(gr_all)[ti])
    t_start <- as.integer(GenomicRanges::start(gr_all)[ti])
    t_end <- as.integer(GenomicRanges::end(gr_all)[ti])
    t_strand <- as.character(GenomicRanges::strand(gr_all)[ti])
    if (t_strand == "*") t_strand <- "+"

    if (!(t_seqid %in% names(seq_lens))) {
      warnings <- c(warnings, sprintf("CDS for %s skipped: seqid '%s' not in FASTA.", tid, t_seqid))
      next
    }

    c_rows <- tx_to_cds[[tid]]
    if (is.null(c_rows) || length(c_rows) == 0L) {
      # Non-coding transcripts naturally have 0 CDS segments; record clearly without fabricating sequence
      records[[length(records) + 1L]] <- list(
        featureId = tid, featureName = tname, geneId = parent_gene, type = "CDS",
        seqId = t_seqid, start = t_start, end = t_end, strand = t_strand,
        length = 0L, status = "skipped", warning = "Transcript has no annotated CDS segments"
      )
      next
    }

    c_sub <- cds_gr[c_rows]
    c_ph <- cds_phases[c_rows]

    c_seqids <- as.character(GenomicRanges::seqnames(c_sub))
    c_starts <- as.integer(GenomicRanges::start(c_sub))
    c_ends <- as.integer(GenomicRanges::end(c_sub))

    if (any(c_seqids != t_seqid) || any(c_starts < 1L) || any(c_ends < c_starts) || any(c_ends > seq_lens[[t_seqid]])) {
      msg <- sprintf("CDS for %s skipped: invalid or out-of-bounds CDS coordinates.", tid)
      warnings <- c(warnings, msg)
      records[[length(records) + 1L]] <- list(
        featureId = tid, featureName = tname, geneId = parent_gene, type = "CDS",
        seqId = t_seqid, start = t_start, end = t_end, strand = t_strand,
        length = 0L, status = "failed", warning = msg
      )
      next
    }

    # Biological 5'->3' ordering
    ord <- order(c_starts, decreasing = identical(t_strand, "-"))
    c_sub <- c_sub[ord]
    c_ph <- c_ph[ord]
    GenomicRanges::strand(c_sub) <- t_strand

    cds_segs <- Biostrings::getSeq(fa, c_sub)
    full_cds <- do.call(Biostrings::xscat, as.list(cds_segs))

    # Apply first CDS segment phase (0, 1, or 2 bases offset to first complete codon)
    first_phase <- c_ph[1]
    warn_msgs <- character(0)
    if (first_phase %in% c(1L, 2L)) {
      if (Biostrings::nchar(full_cds) > first_phase) {
        full_cds <- Biostrings::subseq(full_cds, start = first_phase + 1L)
        warn_msgs <- c(warn_msgs, sprintf("Trimmed %d leading base(s) per GFF3 CDS phase=%d", first_phase, first_phase))
      } else {
        msg <- sprintf("CDS for %s shorter than phase offset (%d).", tid, first_phase)
        warnings <- c(warnings, msg)
        records[[length(records) + 1L]] <- list(
          featureId = tid, featureName = tname, geneId = parent_gene, type = "CDS",
          seqId = t_seqid, start = t_start, end = t_end, strand = t_strand,
          length = 0L, status = "failed", warning = msg
        )
        next
      }
    }

    cds_len <- Biostrings::nchar(full_cds)
    is_multiple_of_3 <- (cds_len > 0L) && ((cds_len %% 3L) == 0L)
    if (!is_multiple_of_3) {
      warn_msgs <- c(warn_msgs, sprintf("Incomplete CDS length (%d bp is not a multiple of 3)", cds_len))
    }

    warn_str <- if (length(warn_msgs) > 0L) paste(warn_msgs, collapse = "; ") else NULL
    if (!is.null(warn_str)) warnings <- c(warnings, paste0(tid, ": ", warn_str))

    if (isTRUE(require_complete_cds) && !is_multiple_of_3) {
      # Still output the raw extracted CDS nucleotide sequence (since it's faithful to coordinates),
      # but flag it as incomplete for protein translation!
      valid_for_translation <- c(valid_for_translation, FALSE)
    } else {
      valid_for_translation <- c(valid_for_translation, cds_len >= 3L)
    }

    hdr <- if (isTRUE(include_header_meta)) {
      sprintf("%s gene=%s loc=%s:%d-%d(%s) cds_segments=%d phase=%d type=CDS length=%d upstream=%dbp downstream=%dbp%s",
              tid, parent_gene, t_seqid, t_start, t_end, t_strand, length(c_sub), first_phase, cds_len,
              as.integer(upstream_bp), as.integer(downstream_bp),
              if (!is_multiple_of_3) " status=INCOMPLETE_CDS" else "")
    } else {
      tid
    }

    seqs[[length(seqs) + 1L]] <- full_cds
    headers <- c(headers, hdr)
    records[[length(records) + 1L]] <- list(
      featureId = tid,
      featureName = tname,
      geneId = parent_gene,
      type = "CDS",
      seqId = t_seqid,
      start = t_start,
      end = t_end,
      strand = t_strand,
      length = as.integer(cds_len),
      cdsSegments = length(c_sub),
      phase = first_phase,
      completeFrame = is_multiple_of_3,
      status = if (is_multiple_of_3) "success" else "warning",
      warning = warn_str
    )
  }

  dna_set <- if (length(seqs) > 0L) {
    ds <- Biostrings::DNAStringSet(seqs)
    names(ds) <- headers
    ds
  } else {
    Biostrings::DNAStringSet()
  }

  list(
    sequences = dna_set,
    validForTranslation = valid_for_translation,
    records = records,
    warnings = warnings
  )
}

