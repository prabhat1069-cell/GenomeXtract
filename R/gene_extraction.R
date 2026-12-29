# gene_extraction.R - Extract complete 1-based inclusive gene sequences with strand awareness

gx_require_extraction_pkgs <- function() {
  for (pkg in c("Biostrings", "GenomicRanges", "Rsamtools", "rtracklayer", "IRanges", "S4Vectors")) {
    if (!requireNamespace(pkg, quietly = TRUE)) {
      stop(paste0("Bioconductor package '", pkg, "' is required for sequence extraction. Please install dependencies in Runtime Manager."))
    }
  }
}

gx_open_indexed_fa <- function(fasta_path, working_dir = dirname(fasta_path)) {
  gx_require_extraction_pkgs()
  idx_res <- gx_index_fasta(fasta_path, working_dir = working_dir, force = FALSE)
  fa <- Rsamtools::FaFile(idx_res$indexedFastaPath, index = idx_res$faiPath)
  Rsamtools::open.FaFile(fa)
  list(fa = fa, seqlengths = stats::setNames(idx_res$chromosomes$length, idx_res$chromosomes$seqId))
}

gx_extract_genes_from_gr <- function(fa_ctx,
                                     gr_genes,
                                     include_header_meta = TRUE,
                                     upstream_bp = 2000L,
                                     downstream_bp = 2000L) {
  fa <- fa_ctx$fa
  seq_lens <- fa_ctx$seqlengths

  results <- list()
  warnings <- character(0)

  if (length(gr_genes) == 0L) {
    return(list(sequences = Biostrings::DNAStringSet(), records = results, warnings = warnings))
  }

  mc <- S4Vectors::mcols(gr_genes)
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_genes))
  names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep("", length(gr_genes))

  valid_idx <- integer(0)
  for (i in seq_along(gr_genes)) {
    sid <- as.character(GenomicRanges::seqnames(gr_genes)[i])
    st <- as.integer(GenomicRanges::start(gr_genes)[i])
    en <- as.integer(GenomicRanges::end(gr_genes)[i])
    gid <- if (!is.na(ids[i]) && nzchar(ids[i])) ids[i] else paste0("gene_", sid, "_", st, "_", en)

    if (!(sid %in% names(seq_lens))) {
      warnings <- c(warnings, sprintf("Gene %s skipped: seqid '%s' not found in FASTA index.", gid, sid))
      next
    }
    if (is.na(st) || is.na(en) || st < 1L || en < st || en > seq_lens[[sid]]) {
      warnings <- c(warnings, sprintf("Gene %s skipped: invalid or out-of-bounds coordinates %s:%d-%d (chrom length %d).",
                                      gid, sid, st, en, seq_lens[[sid]]))
      next
    }
    valid_idx <- c(valid_idx, i)
  }

  if (length(valid_idx) == 0L) {
    return(list(sequences = Biostrings::DNAStringSet(), records = results, warnings = warnings))
  }

  sub_gr <- gr_genes[valid_idx]
  # Normalize strand '.' or '*' to '+' for genomic extraction while preserving label
  orig_strands <- as.character(GenomicRanges::strand(sub_gr))
  query_gr <- sub_gr
  GenomicRanges::strand(query_gr)[orig_strands == "*"] <- "+"

  dna_set <- Biostrings::getSeq(fa, query_gr)

  headers <- character(length(valid_idx))
  for (k in seq_along(valid_idx)) {
    i <- valid_idx[k]
    sid <- as.character(GenomicRanges::seqnames(sub_gr)[k])
    st <- as.integer(GenomicRanges::start(sub_gr)[k])
    en <- as.integer(GenomicRanges::end(sub_gr)[k])
    strand_str <- if (orig_strands[k] == "*") "." else orig_strands[k]
    gid <- if (!is.na(ids[i]) && nzchar(ids[i])) ids[i] else paste0("gene_", sid, "_", st, "_", en)
    gname <- if (!is.na(names_col[i]) && nzchar(names_col[i])) names_col[i] else gid

    hdr <- if (isTRUE(include_header_meta)) {
      sprintf("%s gene=%s loc=%s:%d-%d(%s) type=gene length=%d upstream=%dbp downstream=%dbp",
              gid, gname, sid, st, en, strand_str, Biostrings::width(dna_set)[k],
              as.integer(upstream_bp), as.integer(downstream_bp))
    } else {
      gid
    }
    headers[k] <- hdr
    results[[k]] <- list(
      featureId = gid,
      featureName = gname,
      geneId = gid,
      type = "gene",
      seqId = sid,
      start = st,
      end = en,
      strand = strand_str,
      length = as.integer(Biostrings::width(dna_set)[k]),
      status = "success",
      warning = NULL
    )
  }
  names(dna_set) <- headers

  list(sequences = dna_set, records = results, warnings = warnings)
}

