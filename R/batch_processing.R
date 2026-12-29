# batch_processing.R - Orchestrate batch gene, transcript, CDS, and protein extraction

gx_summarize_genes_by_chromosome <- function(gr_sub, max_per_chr = 200L) {
  if (is.null(gr_sub) || length(gr_sub) == 0L) {
    return(list())
  }
  mc <- S4Vectors::mcols(gr_sub)
  seqids <- as.character(GenomicRanges::seqnames(gr_sub))
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_sub))
  names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep("", length(gr_sub))
  starts <- as.integer(GenomicRanges::start(gr_sub))
  ends <- as.integer(GenomicRanges::end(gr_sub))

  fallback_ids <- paste0("gene_", seqids, "_", starts, "_", ends)
  resolved_ids <- ifelse(!is.na(ids) & nzchar(ids), ids, fallback_ids)
  resolved_names <- ifelse(!is.na(names_col) & nzchar(names_col), names_col, resolved_ids)

  unique_chrs <- sort(unique(seqids))
  out <- vector("list", length(unique_chrs))
  for (ci in seq_along(unique_chrs)) {
    sid <- unique_chrs[ci]
    idx <- which(seqids == sid)
    g_ids <- resolved_ids[idx]
    g_names <- resolved_names[idx]
    keep_first <- !duplicated(g_ids)
    g_ids <- g_ids[keep_first]
    g_names <- g_names[keep_first]
    total_cnt <- length(g_ids)
    cap <- min(total_cnt, max_per_chr)
    gene_entries <- lapply(seq_len(cap), function(k) {
      list(geneId = g_ids[k], geneName = g_names[k])
    })
    out[[ci]] <- list(
      seqId = sid,
      geneCount = as.integer(total_cnt),
      genes = gene_entries
    )
  }
  out
}

gx_run_batch_extraction <- function(fasta_path,
                                    gff3_path,
                                    output_dir,
                                    project_name = "GenomeProject",
                                    assembly_version = "",
                                    selection_mode = "genes",
                                    gene_ids = NULL,
                                    transcript_ids = NULL,
                                    chromosome = NULL,
                                    region_start = NULL,
                                    region_end = NULL,
                                    extract_types = c("gene", "transcript", "cds"),
                                    genetic_code = 1L,
                                    require_complete_cds = TRUE,
                                    include_header_meta = TRUE,
                                    upstream_bp = 2000L,
                                    downstream_bp = 2000L,
                                    promoter_bp = 2000L,
                                    make_zip = FALSE,
                                    cache_dir = NULL,
                                    index_working_dir = dirname(fasta_path)) {
  t0 <- proc.time()[["elapsed"]]
  gx_require_extraction_pkgs()

  gx_progress(5, "Opening indexed reference FASTA...")
  fa_ctx <- gx_open_indexed_fa(fasta_path, working_dir = index_working_dir)
  on.exit(Rsamtools::close.FaFile(fa_ctx$fa), add = TRUE)

  gx_progress(15, "Loading GFF3 annotation ranges...")
  gr_all <- gx_load_granges(gff3_path, cache_dir = cache_dir)
  mc <- S4Vectors::mcols(gr_all)
  types <- tolower(as.character(mc$type))
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_all))
  parents_col <- if ("Parent" %in% colnames(mc)) mc$Parent else vector("list", length(gr_all))

  is_gene <- types %in% c("gene", "pseudogene", "ncrna_gene")
  is_tx <- types %in% c("mrna", "transcript", "lnc_rna", "ncrna", "rrna", "trna", "snorna", "snrna", "mirna")

  target_gene_indices <- integer(0)
  target_tx_indices <- integer(0)

  if (identical(selection_mode, "genes")) {
    g_ids <- as.character(gene_ids)
    target_gene_indices <- which(is_gene & (ids %in% g_ids))
    # Vectorized child transcript lookup (avoids S4 `[[` loop over 150k+ transcripts)
    tx_pairs <- gx_extract_parent_pairs(parents_col, which(is_tx))
    target_tx_indices <- unique(tx_pairs$featIdx[tx_pairs$parentId %in% g_ids])
  } else if (identical(selection_mode, "transcripts")) {
    t_ids <- as.character(transcript_ids)
    target_tx_indices <- which(is_tx & (ids %in% t_ids))
    # Also resolve parent genes
    tx_pairs <- gx_extract_parent_pairs(parents_col, target_tx_indices)
    parent_g_ids <- unique(tx_pairs$parentId)
    target_gene_indices <- which(is_gene & (ids %in% parent_g_ids))
  } else if (identical(selection_mode, "chromosome")) {
    chr_mask <- as.character(GenomicRanges::seqnames(gr_all)) == as.character(chromosome)
    target_gene_indices <- which(is_gene & chr_mask)
    target_tx_indices <- which(is_tx & chr_mask)
  } else if (identical(selection_mode, "region")) {
    q_gr <- GenomicRanges::GRanges(
      seqnames = as.character(chromosome),
      ranges = IRanges::IRanges(start = as.integer(region_start), end = as.integer(region_end))
    )
    ov_hits <- S4Vectors::queryHits(GenomicRanges::findOverlaps(gr_all, q_gr))
    target_gene_indices <- intersect(which(is_gene), ov_hits)
    target_tx_indices <- intersect(which(is_tx), ov_hits)
  } else {
    stop(paste("Unsupported selection_mode:", selection_mode))
  }

  # Sort target genes and transcripts serially by chromosome order, genomic start, end, and feature ID
  sort_serial_indices <- function(idx_vec) {
    if (length(idx_vec) <= 1L) return(idx_vec)
    sub_seq <- as.character(GenomicRanges::seqnames(gr_all)[idx_vec])
    chr_rank <- match(sub_seq, names(fa_ctx$seqlengths))
    chr_rank[is.na(chr_rank)] <- length(fa_ctx$seqlengths) + 1L
    sub_st <- as.integer(GenomicRanges::start(gr_all)[idx_vec])
    sub_en <- as.integer(GenomicRanges::end(gr_all)[idx_vec])
    sub_id <- ids[idx_vec]
    idx_vec[order(chr_rank, sub_st, sub_en, sub_id, na.last = TRUE)]
  }
  target_gene_indices <- sort_serial_indices(target_gene_indices)
  target_tx_indices <- sort_serial_indices(target_tx_indices)

  etypes <- tolower(as.character(extract_types))
  gene_res <- NULL
  tx_res <- NULL
  cds_res <- NULL
  prot_res <- NULL
  flank_res <- NULL
  subfeat_res <- NULL

  # Annotation QC metrics
  ann_starts <- as.integer(GenomicRanges::start(gr_all))
  ann_ends <- as.integer(GenomicRanges::end(gr_all))
  ann_seqids <- as.character(GenomicRanges::seqnames(gr_all))
  known_seq_mask <- ann_seqids %in% names(fa_ctx$seqlengths)
  ann_oob <- if (any(known_seq_mask)) {
    sum(ann_ends[known_seq_mask] > fa_ctx$seqlengths[ann_seqids[known_seq_mask]], na.rm = TRUE)
  } else 0L
  child_mask <- types %in% c("mrna", "transcript", "exon", "cds", "five_prime_utr", "three_prime_utr")
  missing_par <- if (any(child_mask)) {
    if (!("Parent" %in% colnames(mc))) sum(child_mask) else {
      pars_chk <- mc$Parent[child_mask]
      sum(vapply(as.list(pars_chk), function(x) length(unlist(x)) == 0L || all(!nzchar(as.character(unlist(x)))), logical(1)))
    }
  } else 0L

  annotation_qc <- list(
    totalRecords = length(gr_all),
    genesIdentified = sum(is_gene),
    transcriptsIdentified = sum(is_tx),
    exonsIdentified = sum(types == "exon"),
    cdsIdentified = sum(types == "cds"),
    utrsIdentified = sum(types %in% c("five_prime_utr", "three_prime_utr", "utr", "5utr", "3utr")),
    invalidCoordinates = sum(is.na(ann_starts) | is.na(ann_ends) | ann_starts < 1L | ann_ends < ann_starts),
    outOfBounds = ann_oob,
    missingParents = missing_par
  )

  missing_genes <- if (identical(selection_mode, "genes") && length(gene_ids) > 0L) {
    setdiff(as.character(gene_ids), ids[target_gene_indices])
  } else character(0)
  requested_genes_count <- if (identical(selection_mode, "genes")) length(unique(as.character(gene_ids))) else length(target_gene_indices)

  if ("gene" %in% etypes || "flanks" %in% etypes) {
    gx_progress(35, sprintf("Extracting %d gene sequence(s)...", length(target_gene_indices)))
    gene_res <- gx_extract_genes_from_gr(
      fa_ctx, gr_all[target_gene_indices],
      include_header_meta = include_header_meta,
      upstream_bp = as.integer(upstream_bp),
      downstream_bp = as.integer(downstream_bp)
    )
    if (exists("gx_extract_gene_flanks_from_gr")) {
      tx_pairs_sub <- gx_extract_parent_pairs(parents_col, target_tx_indices)
      tx_map <- if (length(tx_pairs_sub$parentId) > 0L) {
        split(ids[tx_pairs_sub$featIdx], tx_pairs_sub$parentId)
      } else list()
      flank_res <- gx_extract_gene_flanks_from_gr(
        fa_ctx, gr_all[target_gene_indices],
        tx_map_by_gene = tx_map,
        upstream_bp = as.integer(upstream_bp),
        downstream_bp = as.integer(downstream_bp),
        include_header_meta = include_header_meta
      )
    }
  }

  if (any(c("promoter", "exon", "intron", "utr", "transcript", "gene") %in% etypes) && exists("gx_extract_subgene_features")) {
    gx_progress(45, sprintf("Extracting sub-gene features (promoters, exons, introns, UTRs) for %d transcript(s)...", length(target_tx_indices)))
    subfeat_res <- gx_extract_subgene_features(
      fa_ctx, gr_all, target_tx_indices,
      promoter_bp = as.integer(promoter_bp),
      upstream_bp = as.integer(upstream_bp),
      downstream_bp = as.integer(downstream_bp),
      include_header_meta = include_header_meta
    )
  }

  if ("transcript" %in% etypes) {
    gx_progress(55, sprintf("Reconstructing %d spliced transcript sequence(s)...", length(target_tx_indices)))
    tx_res <- gx_extract_transcripts_from_gr(
      fa_ctx, gr_all, target_tx_indices,
      include_header_meta = include_header_meta,
      upstream_bp = as.integer(upstream_bp),
      downstream_bp = as.integer(downstream_bp)
    )
  }

  if ("cds" %in% etypes || "protein" %in% etypes) {
    gx_progress(72, sprintf("Extracting CDS sequences for %d transcript(s)...", length(target_tx_indices)))
    cds_res <- gx_extract_cds_from_gr(
      fa_ctx, gr_all, target_tx_indices,
      require_complete_cds = require_complete_cds,
      include_header_meta = include_header_meta,
      upstream_bp = as.integer(upstream_bp),
      downstream_bp = as.integer(downstream_bp)
    )
  }

  extra_warnings <- character(0)
  if ("protein" %in% etypes && !is.null(cds_res)) {
    gx_progress(85, "Translating valid CDS sequences to protein...")
    prot_res <- gx_translate_cds(
      cds_res,
      genetic_code = as.integer(genetic_code),
      require_complete_cds = require_complete_cds,
      include_header_meta = include_header_meta,
      upstream_bp = as.integer(upstream_bp),
      downstream_bp = as.integer(downstream_bp)
    )
    # If user requested ONLY protein and not CDS, omit CDS file write while preserving CDS warnings
    if (!("cds" %in% etypes)) {
      extra_warnings <- cds_res$warnings
      cds_res <- NULL
    }
  }

  genes_by_chr <- if (length(target_gene_indices) > 0L) {
    gx_summarize_genes_by_chromosome(gr_all[target_gene_indices])
  } else if (length(target_tx_indices) > 0L) {
    gx_summarize_genes_by_chromosome(gr_all[target_tx_indices])
  } else {
    list()
  }

  dur_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  gx_progress(94, "Writing FASTA files, annotation CSV, and extraction report...")

  out <- gx_write_extraction_outputs(
    output_dir = output_dir,
    project_name = project_name,
    assembly_version = assembly_version,
    gene_res = gene_res,
    tx_res = tx_res,
    cds_res = cds_res,
    prot_res = prot_res,
    flank_res = flank_res,
    subfeat_res = subfeat_res,
    annotation_qc = annotation_qc,
    missing_genes = missing_genes,
    requested_genes_count = requested_genes_count,
    run_params = list(upstreamBp = upstream_bp, downstreamBp = downstream_bp, promoterBp = promoter_bp),
    make_zip = isTRUE(make_zip),
    duration_ms = dur_ms
  )

  merged_warnings <- as.list(unique(c(unlist(out$warnings, use.names = FALSE), extra_warnings)))

  gx_progress(100, "Sequence extraction job finished.")

  list(
    selectedGenesCount = length(target_gene_indices),
    extractedGenesCount = if (!is.null(gene_res)) length(gene_res$sequences) else 0L,
    extractedTranscriptsCount = if (!is.null(tx_res)) length(tx_res$sequences) else 0L,
    cdsCount = if (!is.null(cds_res)) length(cds_res$sequences) else 0L,
    proteinCount = if (!is.null(prot_res)) length(prot_res$sequences) else 0L,
    genesByChromosome = genes_by_chr,
    outputDir = out$outputDir,
    geneFastaPath = out$geneFastaPath,
    transcriptFastaPath = out$transcriptFastaPath,
    cdsFastaPath = out$cdsFastaPath,
    proteinFastaPath = out$proteinFastaPath,
    annotationCsvPath = out$annotationCsvPath,
    reportPath = out$reportPath,
    geneCoordinatesCsvPath = out$geneCoordinatesCsvPath,
    geneCoordinatesXlsxPath = out$geneCoordinatesXlsxPath,
    featureCoordinatesCsvPath = out$featureCoordinatesCsvPath,
    featureCoordinatesXlsxPath = out$featureCoordinatesXlsxPath,
    qcSummaryPath = out$qcSummaryPath,
    zipArchivePath = out$zipArchivePath,
    successCount = out$successCount,
    failureCount = out$failureCount,
    warnings = merged_warnings,
    durationMs = dur_ms
  )
}

