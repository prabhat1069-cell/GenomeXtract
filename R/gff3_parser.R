# gff3_parser.R - GFF3/GFF parsing using rtracklayer and GenomicRanges

gx_require_gff_pkgs <- function() {
  for (pkg in c("rtracklayer", "GenomicRanges", "S4Vectors", "IRanges")) {
    if (!requireNamespace(pkg, quietly = TRUE)) {
      stop(paste0("Bioconductor package '", pkg, "' is required for GFF3 processing. Please install dependencies in Runtime Manager."))
    }
  }
}

gx_first_attr <- function(val) {
  if (is.null(val) || length(val) == 0L) return("")
  if (is.list(val) || methods::is(val, "CharacterList")) {
    v <- unlist(val, use.names = FALSE)
    if (length(v) == 0L) return("")
    return(as.character(v[1]))
  }
  s <- as.character(val[1])
  if (is.na(s)) "" else s
}

gx_all_parents <- function(val) {
  if (is.null(val) || length(val) == 0L) return(character(0))
  v <- unlist(val, use.names = FALSE)
  v <- as.character(v[!is.na(v) & nzchar(v)])
  if (length(v) == 0L) return(character(0))
  unique(unlist(strsplit(v, ",")))
}

# Vectorized extraction of (feature_index, parent_id) pairs for a subset of indices.
# Avoids S4 `[[` dispatch inside million-iteration loops.
gx_extract_parent_pairs <- function(parents_col, idx_vec) {
  if (length(idx_vec) == 0L || is.null(parents_col)) {
    return(list(featIdx = integer(0), parentId = character(0)))
  }
  sub_p <- parents_col[idx_vec]
  if (is.list(sub_p) || methods::is(sub_p, "List")) {
    lens <- S4Vectors::elementNROWS(sub_p)
    flat <- as.character(unlist(sub_p, use.names = FALSE))
    rep_idx <- rep.int(idx_vec, lens)
  } else {
    flat <- as.character(sub_p)
    rep_idx <- idx_vec
  }

  keep <- !is.na(flat) & nzchar(flat)
  if (!any(keep)) {
    return(list(featIdx = integer(0), parentId = character(0)))
  }
  flat <- flat[keep]
  rep_idx <- rep_idx[keep]

  # Handle any comma-separated parent lists that were not already split
  has_comma <- grepl(",", flat, fixed = TRUE)
  if (any(has_comma)) {
    parts <- strsplit(flat[has_comma], ",", fixed = TRUE)
    part_lens <- lengths(parts)
    flat <- c(flat[!has_comma], unlist(parts, use.names = FALSE))
    rep_idx <- c(rep_idx[!has_comma], rep.int(rep_idx[has_comma], part_lens))
  }

  list(featIdx = rep_idx, parentId = flat)
}

gx_parse_gff3 <- function(gff3_path, cache_dir = NULL) {
  t0 <- proc.time()[["elapsed"]]
  gx_require_gff_pkgs()

  if (!file.exists(gff3_path)) {
    stop(paste("GFF3 file not found:", gff3_path))
  }

  fsize <- as.numeric(file.info(gff3_path)$size)
  gx_progress(10, paste("Importing GFF3 annotations via rtracklayer:", basename(gff3_path)))

  gr <- tryCatch({
    rtracklayer::import.gff3(gff3_path)
  }, error = function(e) {
    # Fallback to general GFF import if GFF2/GTF-like attributes exist
    rtracklayer::import(gff3_path)
  })

  total_features <- length(gr)
  gx_progress(45, sprintf("Parsed %s GFF3 features; extracting metadata...", format(total_features, big.mark = ",")))

  mc <- S4Vectors::mcols(gr)
  types <- as.character(mc$type)
  type_tab <- as.list(table(types))

  seqids <- as.character(GenomicRanges::seqnames(gr))
  starts <- as.integer(GenomicRanges::start(gr))
  ends <- as.integer(GenomicRanges::end(gr))
  strands <- as.character(GenomicRanges::strand(gr))
  strands[strands == "*"] <- "."
  sources <- if ("source" %in% colnames(mc)) as.character(mc$source) else rep("", total_features)

  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep(NA_character_, total_features)
  names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep(NA_character_, total_features)
  biotype_col <- if ("gene_biotype" %in% colnames(mc)) {
    as.character(mc$gene_biotype)
  } else if ("biotype" %in% colnames(mc)) {
    as.character(mc$biotype)
  } else {
    rep(NA_character_, total_features)
  }
  parents_col <- if ("Parent" %in% colnames(mc)) mc$Parent else NULL

  types_lower <- tolower(types)
  is_gene <- types_lower %in% c("gene", "pseudogene", "ncrna_gene")
  is_tx   <- types_lower %in% c("mrna", "transcript", "lnc_rna", "ncrna", "rrna", "trna", "snorna", "snrna", "mirna")
  is_exon <- types_lower == "exon"
  is_cds  <- types_lower == "cds"
  is_utr  <- types_lower %in% c("five_prime_utr", "three_prime_utr", "utr", "5utr", "3utr")

  gene_idx <- which(is_gene)
  tx_idx   <- which(is_tx)
  exon_idx <- which(is_exon)
  cds_idx  <- which(is_cds)
  utr_idx  <- which(is_utr)

  gx_progress(55, sprintf("Indexing %s transcripts across %s genes...",
                          format(length(tx_idx), big.mark = ","),
                          format(length(gene_idx), big.mark = ",")))

  # Vectorized transcript -> gene mapping
  tx_pairs <- gx_extract_parent_pairs(parents_col, tx_idx)
  tx_ids_all <- ids[tx_idx]
  valid_tx_mask <- !is.na(tx_ids_all) & nzchar(tx_ids_all)

  # Map tx_id -> first parent gene_id using vectorized match
  tx_pair_tids <- ids[tx_pairs$featIdx]
  keep_tp <- !is.na(tx_pair_tids) & nzchar(tx_pair_tids)
  tx_pair_tids <- tx_pair_tids[keep_tp]
  tx_pair_gids <- tx_pairs$parentId[keep_tp]

  # Deduplicate transcript ID -> first gene ID for child lookup
  first_tx_pos <- !duplicated(tx_pair_tids)
  map_tx_keys <- tx_pair_tids[first_tx_pos]
  map_tx_vals <- tx_pair_gids[first_tx_pos]

  tx_counts_tab <- if (length(tx_pair_gids) > 0L) table(tx_pair_gids) else integer(0)

  gx_progress(65, sprintf("Counting %s exons...", format(length(exon_idx), big.mark = ",")))
  exon_pairs <- gx_extract_parent_pairs(parents_col, exon_idx)
  exon_counts_tab <- if (length(exon_pairs$parentId) > 0L) {
    m_tx <- match(exon_pairs$parentId, map_tx_keys)
    exon_gids <- ifelse(!is.na(m_tx), map_tx_vals[m_tx], exon_pairs$parentId)
    table(exon_gids)
  } else {
    integer(0)
  }

  gx_progress(75, sprintf("Counting %s CDS segments...", format(length(cds_idx), big.mark = ",")))
  cds_pairs <- gx_extract_parent_pairs(parents_col, cds_idx)
  cds_counts_tab <- if (length(cds_pairs$parentId) > 0L) {
    m_tx <- match(cds_pairs$parentId, map_tx_keys)
    cds_gids <- ifelse(!is.na(m_tx), map_tx_vals[m_tx], cds_pairs$parentId)
    table(cds_gids)
  } else {
    integer(0)
  }

  gx_progress(84, sprintf("Building summary table for %s genes...", format(length(gene_idx), big.mark = ",")))

  if (length(gene_idx) > 0L) {
    g_ids <- ids[gene_idx]
    missing_id <- is.na(g_ids) | !nzchar(g_ids)
    if (any(missing_id)) {
      g_ids[missing_id] <- paste0("gene_", seqids[gene_idx[missing_id]], "_",
                                  starts[gene_idx[missing_id]], "_", ends[gene_idx[missing_id]])
    }
    g_names <- names_col[gene_idx]
    missing_name <- is.na(g_names) | !nzchar(g_names)
    if (any(missing_name)) g_names[missing_name] <- g_ids[missing_name]

    g_biotypes <- biotype_col[gene_idx]
    g_biotypes[!is.na(g_biotypes) & !nzchar(g_biotypes)] <- NA_character_

    g_sources <- sources[gene_idx]
    g_sources[is.na(g_sources)] <- ""

    lookup_counts <- function(tab, keys) {
      if (length(tab) == 0L) return(rep(0L, length(keys)))
      m <- match(keys, names(tab))
      res <- as.integer(tab[m])
      res[is.na(res)] <- 0L
      res
    }

    genes_df <- data.frame(
      geneId          = g_ids,
      geneName        = g_names,
      seqId           = seqids[gene_idx],
      source          = g_sources,
      start           = starts[gene_idx],
      end             = ends[gene_idx],
      strand          = strands[gene_idx],
      length          = ends[gene_idx] - starts[gene_idx] + 1L,
      biotype         = g_biotypes,
      transcriptCount = lookup_counts(tx_counts_tab, g_ids),
      exonCount       = lookup_counts(exon_counts_tab, g_ids),
      cdsCount        = lookup_counts(cds_counts_tab, g_ids),
      stringsAsFactors = FALSE
    )
  } else {
    genes_df <- data.frame(
      geneId = character(0), geneName = character(0), seqId = character(0),
      source = character(0), start = integer(0), end = integer(0),
      strand = character(0), length = integer(0), biotype = character(0),
      transcriptCount = integer(0), exonCount = integer(0), cdsCount = integer(0),
      stringsAsFactors = FALSE
    )
  }

  if (!is.null(cache_dir) && nzchar(cache_dir)) {
    gx_progress(92, "Caching parsed GFF3 GRanges index for fast gene exploration...")
    dir.create(cache_dir, recursive = TRUE, showWarnings = FALSE)
    saveRDS(gr, file = file.path(cache_dir, "gff3_granges.rds"), compress = FALSE)
  }

  dur_ms <- round((proc.time()[["elapsed"]] - t0) * 1000)
  gx_progress(100, sprintf("Loaded %d genes, %d transcripts, %d exons, %d CDS.",
                           length(gene_idx), length(tx_idx), length(exon_idx), length(cds_idx)))

  list(
    gff3Path        = normalizePath(gff3_path, winslash = "\\", mustWork = FALSE),
    fileName        = basename(gff3_path),
    fileSizeBytes   = fsize,
    totalFeatures   = total_features,
    featureCounts   = type_tab,
    geneCount       = length(gene_idx),
    transcriptCount = length(tx_idx),
    exonCount       = length(exon_idx),
    cdsCount        = length(cds_idx),
    utrCount        = length(utr_idx),
    seqIds          = unique(seqids),
    genes           = genes_df,
    durationMs      = dur_ms
  )
}
