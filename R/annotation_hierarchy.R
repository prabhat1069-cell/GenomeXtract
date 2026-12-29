# annotation_hierarchy.R - Build Gene -> Transcript -> Exon / CDS / UTR biological hierarchy

gx_load_granges <- function(gff3_path, cache_dir = NULL) {
  gx_require_gff_pkgs()
  if (!is.null(cache_dir) && file.exists(file.path(cache_dir, "gff3_granges.rds"))) {
    return(readRDS(file.path(cache_dir, "gff3_granges.rds")))
  }
  rtracklayer::import.gff3(gff3_path)
}

gx_get_gene_hierarchy <- function(gff3_path, gene_id, cache_dir = NULL) {
  gx_progress(15, paste("Loading GFF3 annotation index for", gene_id, "..."))
  gr <- gx_load_granges(gff3_path, cache_dir = cache_dir)

  gx_progress(45, paste("Locating gene", gene_id, "and child features..."))
  mc <- S4Vectors::mcols(gr)
  types <- tolower(as.character(mc$type))
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr))
  names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep("", length(gr))

  is_gene_feat <- types %in% c("gene", "pseudogene", "ncrna_gene")
  gene_idx <- which(is_gene_feat & !is.na(ids) & ids == gene_id)
  if (length(gene_idx) == 0L) {
    q_lower <- tolower(gene_id)
    gene_idx <- which(is_gene_feat & !is.na(ids) & tolower(ids) == q_lower)
  }
  if (length(gene_idx) == 0L) {
    gene_idx <- which(is_gene_feat & !is.na(names_col) & names_col == gene_id)
  }
  if (length(gene_idx) == 0L) {
    q_lower <- tolower(gene_id)
    gene_idx <- which(is_gene_feat & !is.na(names_col) & tolower(names_col) == q_lower)
  }
  if (length(gene_idx) == 0L) {
    stop(paste("Gene ID or Name not found in GFF3:", gene_id))
  }
  g_i <- gene_idx[1]
  if (!is.na(ids[g_i]) && nzchar(ids[g_i])) {
    gene_id <- ids[g_i]
  }
  g_seq <- as.character(GenomicRanges::seqnames(gr)[g_i])
  g_start <- as.integer(GenomicRanges::start(gr)[g_i])
  g_end <- as.integer(GenomicRanges::end(gr)[g_i])
  g_strand <- as.character(GenomicRanges::strand(gr)[g_i])
  if (g_strand == "*") g_strand <- "."

  g_name <- if (!is.na(names_col[g_i]) && nzchar(names_col[g_i])) names_col[g_i] else gene_id

  # Restrict to same seqid + gene coordinate window FIRST (reduces millions of features to ~10-100)
  same_region <- which(
    as.character(GenomicRanges::seqnames(gr)) == g_seq &
    GenomicRanges::start(gr) >= g_start &
    GenomicRanges::end(gr) <= g_end
  )

  gx_progress(70, sprintf("Building transcript hierarchy (%d regional features)...", length(same_region)))

  sub_mc <- mc[same_region, , drop = FALSE]
  sub_types <- types[same_region]
  sub_ids <- ids[same_region]
  sub_names <- names_col[same_region]
  sub_starts <- as.integer(GenomicRanges::start(gr)[same_region])
  sub_ends <- as.integer(GenomicRanges::end(gr)[same_region])
  sub_strands <- as.character(GenomicRanges::strand(gr)[same_region])
  sub_parents <- if ("Parent" %in% colnames(sub_mc)) sub_mc$Parent else vector("list", length(same_region))
  sub_phases <- if ("phase" %in% colnames(sub_mc)) as.integer(sub_mc$phase) else rep(NA_integer_, length(same_region))

  # Find child transcripts whose Parent includes gene_id (only scanning same_region)
  is_tx_type <- sub_types %in% c("mrna", "transcript", "lnc_rna", "ncrna", "rrna", "trna", "snorna", "snrna", "mirna")
  tx_local_indices <- which(is_tx_type)
  matching_tx_local <- integer(0)
  for (ti in tx_local_indices) {
    if (gene_id %in% gx_all_parents(sub_parents[[ti]])) {
      matching_tx_local <- c(matching_tx_local, ti)
    }
  }

  # Pre-extract parent lists once for the small regional subset
  sub_parent_list <- lapply(seq_along(same_region), function(k) gx_all_parents(sub_parents[[k]]))

  transcripts <- lapply(matching_tx_local, function(ti) {
    tid <- sub_ids[ti]
    if (is.na(tid) || !nzchar(tid)) tid <- paste0(gene_id, "_tx_", same_region[ti])
    tname <- if (!is.na(sub_names[ti]) && nzchar(sub_names[ti])) sub_names[ti] else tid
    t_strand <- sub_strands[ti]
    if (t_strand == "*") t_strand <- g_strand

    exons <- list()
    cds_list <- list()
    utrs <- list()

    for (ci in seq_along(same_region)) {
      if (!(tid %in% sub_parent_list[[ci]])) next
      ctype <- sub_types[ci]
      c_id <- if (!is.na(sub_ids[ci]) && nzchar(sub_ids[ci])) sub_ids[ci] else paste0(ctype, "_", same_region[ci])
      c_start <- sub_starts[ci]
      c_end <- sub_ends[ci]

      if (ctype == "exon") {
        exons[[length(exons) + 1L]] <- list(id = c_id, start = c_start, end = c_end, rank = 0L)
      } else if (ctype == "cds") {
        ph <- sub_phases[ci]
        if (is.na(ph)) ph <- 0L
        cds_list[[length(cds_list) + 1L]] <- list(id = c_id, start = c_start, end = c_end, phase = ph, rank = 0L)
      } else if (ctype %in% c("five_prime_utr", "three_prime_utr", "utr", "5utr", "3utr")) {
        utype <- if (ctype %in% c("five_prime_utr", "5utr")) "five_prime_UTR" else if (ctype %in% c("three_prime_utr", "3utr")) "three_prime_UTR" else "UTR"
        utrs[[length(utrs) + 1L]] <- list(id = c_id, type = utype, start = c_start, end = c_end)
      }
    }

    # Sort exons and CDS in biological 5'->3' order (+ ascending, - descending)
    if (length(exons) > 0L) {
      ord <- order(vapply(exons, function(x) x$start, integer(1)), decreasing = identical(t_strand, "-"))
      exons <- exons[ord]
      for (k in seq_along(exons)) exons[[k]]$rank <- k
    }
    if (length(cds_list) > 0L) {
      ord <- order(vapply(cds_list, function(x) x$start, integer(1)), decreasing = identical(t_strand, "-"))
      cds_list <- cds_list[ord]
      for (k in seq_along(cds_list)) cds_list[[k]]$rank <- k
    }

    list(
      transcriptId = tid,
      transcriptName = tname,
      parentGeneId = gene_id,
      seqId = g_seq,
      start = sub_starts[ti],
      end = sub_ends[ti],
      strand = t_strand,
      exons = exons,
      cds = cds_list,
      utrs = utrs
    )
  })

  gx_progress(100, sprintf("Loaded %d transcript(s) for %s.", length(transcripts), gene_id))

  list(
    gene = list(
      geneId = gene_id,
      geneName = g_name,
      seqId = g_seq,
      start = g_start,
      end = g_end,
      strand = g_strand,
      length = g_end - g_start + 1L,
      transcriptCount = length(transcripts)
    ),
    transcripts = transcripts
  )
}
