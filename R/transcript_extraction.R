# transcript_extraction.R - Exon-spliced, strand-aware 5'->3' transcript sequence reconstruction

gx_extract_transcripts_from_gr <- function(fa_ctx,
                                           gr_all,
                                           target_tx_indices,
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

  exon_idx <- which(types == "exon")
  exon_gr <- gr_all[exon_idx]

  # Vectorized transcript -> exon row lookup (only for target_tx_indices)
  target_tids <- ifelse(!is.na(ids[target_tx_indices]) & nzchar(ids[target_tx_indices]),
                        ids[target_tx_indices], paste0("tx_", target_tx_indices))
  exon_pairs <- gx_extract_parent_pairs(parents_col, exon_idx)
  keep_ep <- exon_pairs$parentId %in% target_tids
  tx_to_exons <- if (any(keep_ep)) {
    split(match(exon_pairs$featIdx[keep_ep], exon_idx), exon_pairs$parentId[keep_ep])
  } else {
    list()
  }

  seqs <- list()
  headers <- character(0)
  records <- list()
  warnings <- character(0)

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
      warnings <- c(warnings, sprintf("Transcript %s skipped: seqid '%s' not in FASTA.", tid, t_seqid))
      next
    }

    e_rows <- tx_to_exons[[tid]]
    if (is.null(e_rows) || length(e_rows) == 0L) {
      warnings <- c(warnings, sprintf("Transcript %s has no annotated exon records; skipped spliced transcript extraction.", tid))
      records[[length(records) + 1L]] <- list(
        featureId = tid, featureName = tname, geneId = parent_gene, type = "transcript",
        seqId = t_seqid, start = t_start, end = t_end, strand = t_strand,
        length = 0L, status = "failed", warning = "No exon records found for transcript"
      )
      next
    }

    e_sub <- exon_gr[e_rows]
    # Filter to matching seqid and valid bounds
    e_seqids <- as.character(GenomicRanges::seqnames(e_sub))
    e_starts <- as.integer(GenomicRanges::start(e_sub))
    e_ends <- as.integer(GenomicRanges::end(e_sub))

    if (any(e_seqids != t_seqid) || any(e_starts < 1L) || any(e_ends < e_starts) || any(e_ends > seq_lens[[t_seqid]])) {
      warnings <- c(warnings, sprintf("Transcript %s skipped: invalid or out-of-bounds exon coordinates.", tid))
      records[[length(records) + 1L]] <- list(
        featureId = tid, featureName = tname, geneId = parent_gene, type = "transcript",
        seqId = t_seqid, start = t_start, end = t_end, strand = t_strand,
        length = 0L, status = "failed", warning = "Invalid or out-of-bounds exon coordinates"
      )
      next
    }

    # Biological 5'->3' exon ordering: ascending start for '+', descending start for '-'
    ord <- order(e_starts, decreasing = identical(t_strand, "-"))
    e_sub <- e_sub[ord]
    GenomicRanges::strand(e_sub) <- t_strand

    exon_seqs <- Biostrings::getSeq(fa, e_sub)
    spliced <- do.call(Biostrings::xscat, as.list(exon_seqs))

    hdr <- if (isTRUE(include_header_meta)) {
      sprintf("%s gene=%s loc=%s:%d-%d(%s) exons=%d type=transcript length=%d upstream=%dbp downstream=%dbp",
              tid, parent_gene, t_seqid, t_start, t_end, t_strand, length(e_sub), Biostrings::nchar(spliced),
              as.integer(upstream_bp), as.integer(downstream_bp))
    } else {
      tid
    }

    seqs[[length(seqs) + 1L]] <- spliced
    headers <- c(headers, hdr)
    records[[length(records) + 1L]] <- list(
      featureId = tid,
      featureName = tname,
      geneId = parent_gene,
      type = "transcript",
      seqId = t_seqid,
      start = t_start,
      end = t_end,
      strand = t_strand,
      length = as.integer(Biostrings::nchar(spliced)),
      exonCount = length(e_sub),
      status = "success",
      warning = NULL
    )
  }

  dna_set <- if (length(seqs) > 0L) {
    ds <- Biostrings::DNAStringSet(seqs)
    names(ds) <- headers
    ds
  } else {
    Biostrings::DNAStringSet()
  }

  list(sequences = dna_set, records = records, warnings = warnings)
}

