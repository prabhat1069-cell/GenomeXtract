# annotation_validation.R - Compare FASTA & GFF3 seqids, validate coordinates & parent integrity

gx_validate_annotations <- function(gff3_path, fasta_chromosomes_df = NULL) {
  t0 <- proc.time()[["elapsed"]]
  gx_require_gff_pkgs()

  if (!file.exists(gff3_path)) {
    stop(paste("GFF3 file not found:", gff3_path))
  }

  gx_progress(10, "Reading GFF3 for compatibility and coordinate validation...")
  parse_errors <- character(0)

  gr <- tryCatch({
    rtracklayer::import.gff3(gff3_path)
  }, error = function(e) {
    parse_errors <<- c(parse_errors, conditionMessage(e))
    NULL
  })

  if (is.null(gr)) {
    return(list(
      gff3Path = gff3_path,
      fileName = basename(gff3_path),
      fileSizeBytes = as.numeric(file.info(gff3_path)$size),
      totalFeatures = 0L,
      featureCounts = list(),
      geneCount = 0L,
      transcriptCount = 0L,
      exonCount = 0L,
      cdsCount = 0L,
      utrCount = 0L,
      matchingSeqIds = character(0),
      missingInFastaSeqIds = character(0),
      fastaOnlySeqIds = if (!is.null(fasta_chromosomes_df)) as.character(fasta_chromosomes_df$seqId) else character(0),
      invalidCoordinatesCount = 0L,
      outOfBoundsCount = 0L,
      missingParentCount = 0L,
      parsingErrors = parse_errors,
      validationStatus = "incompatible",
      durationMs = round((proc.time()[["elapsed"]] - t0) * 1000)
    ))
  }

  seqids <- as.character(GenomicRanges::seqnames(gr))
  starts <- as.integer(GenomicRanges::start(gr))
  ends <- as.integer(GenomicRanges::end(gr))
  types <- as.character(S4Vectors::mcols(gr)$type)
  mc <- S4Vectors::mcols(gr)

  gff_seqids <- unique(seqids)
  invalid_coords <- sum(is.na(starts) | is.na(ends) | starts < 1L | ends < starts)

  out_of_bounds <- 0L
  matching_ids <- character(0)
  missing_in_fasta <- character(0)
  fasta_only <- character(0)

  if (!is.null(fasta_chromosomes_df) && nrow(fasta_chromosomes_df) > 0L) {
    fasta_ids <- as.character(fasta_chromosomes_df$seqId)
    fasta_lens <- stats::setNames(as.numeric(fasta_chromosomes_df$length), fasta_ids)

    matching_ids <- intersect(gff_seqids, fasta_ids)
    missing_in_fasta <- setdiff(gff_seqids, fasta_ids)
    fasta_only <- setdiff(fasta_ids, gff_seqids)

    known_mask <- seqids %in% fasta_ids
    if (any(known_mask)) {
      max_lens <- fasta_lens[seqids[known_mask]]
      out_of_bounds <- sum(ends[known_mask] > max_lens, na.rm = TRUE)
    }
  }

  # Check missing Parent attributes on sub-gene features (mRNA/transcript/exon/CDS)
  child_mask <- tolower(types) %in% c("mrna", "transcript", "exon", "cds", "five_prime_utr", "three_prime_utr")
  missing_parent_count <- 0L
  if (any(child_mask)) {
    if (!("Parent" %in% colnames(mc))) {
      missing_parent_count <- sum(child_mask)
    } else {
      pars <- mc$Parent[child_mask]
      empty_mask <- vapply(as.list(pars), function(x) length(unlist(x)) == 0L || all(!nzchar(as.character(unlist(x)))), logical(1))
      missing_parent_count <- sum(empty_mask)
    }
  }

  type_tab <- as.list(table(types))
  status <- if (length(parse_errors) > 0L || (length(gff_seqids) > 0L && !is.null(fasta_chromosomes_df) && length(matching_ids) == 0L)) {
    "incompatible"
  } else if (length(missing_in_fasta) > 0L || invalid_coords > 0L || out_of_bounds > 0L || missing_parent_count > 0L) {
    "warnings"
  } else {
    "compatible"
  }

  gx_progress(100, paste("GFF3 compatibility check:", status))

  list(
    gff3Path = normalizePath(gff3_path, winslash = "\\", mustWork = FALSE),
    fileName = basename(gff3_path),
    fileSizeBytes = as.numeric(file.info(gff3_path)$size),
    totalFeatures = length(gr),
    featureCounts = type_tab,
    geneCount = sum(tolower(types) %in% c("gene", "pseudogene", "ncrna_gene")),
    transcriptCount = sum(tolower(types) %in% c("mrna", "transcript", "lnc_rna", "ncrna", "rrna", "trna")),
    exonCount = sum(tolower(types) == "exon"),
    cdsCount = sum(tolower(types) == "cds"),
    utrCount = sum(tolower(types) %in% c("five_prime_utr", "three_prime_utr", "utr")),
    matchingSeqIds = matching_ids,
    missingInFastaSeqIds = missing_in_fasta,
    fastaOnlySeqIds = fasta_only,
    invalidCoordinatesCount = invalid_coords,
    outOfBoundsCount = out_of_bounds,
    missingParentCount = missing_parent_count,
    parsingErrors = parse_errors,
    validationStatus = status,
    durationMs = round((proc.time()[["elapsed"]] - t0) * 1000)
  )
}

