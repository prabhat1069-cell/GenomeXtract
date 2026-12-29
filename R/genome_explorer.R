# genome_explorer.R - Chromosome-wise gene density bins and coordinate window inspection

gx_explore_chromosome_region <- function(gff3_path,
                                         seq_id,
                                         chrom_length,
                                         region_start = 1L,
                                         region_end = NULL,
                                         bins = 40L,
                                         cache_dir = NULL) {
  gr <- gx_load_granges(gff3_path, cache_dir = cache_dir)
  if (is.null(region_end) || is.na(region_end)) region_end <- chrom_length

  chr_gr <- gr[as.character(GenomicRanges::seqnames(gr)) == seq_id]
  types <- tolower(as.character(S4Vectors::mcols(chr_gr)$type))
  gene_gr <- chr_gr[types %in% c("gene", "pseudogene", "ncrna_gene")]

  # Compute density histogram across [1, chrom_length]
  len <- max(1, as.numeric(chrom_length))
  n_bins <- max(5L, min(100L, as.integer(bins)))
  bin_size <- ceiling(len / n_bins)
  starts_g <- as.numeric(GenomicRanges::start(gene_gr))

  density_bins <- lapply(seq_len(n_bins), function(b) {
    b_start <- (b - 1) * bin_size + 1
    b_end <- min(len, b * bin_size)
    cnt <- sum(starts_g >= b_start & starts_g <= b_end)
    list(
      binIndex = b,
      start = b_start,
      end = b_end,
      label = paste0(round(b_start / 1e6, 2), "Mb"),
      geneCount = cnt
    )
  })

  # Find overlapping features in [region_start, region_end]
  q_gr <- GenomicRanges::GRanges(seqnames = seq_id, ranges = IRanges::IRanges(start = region_start, end = region_end))
  hits <- GenomicRanges::findOverlaps(chr_gr, q_gr)
  ov_gr <- chr_gr[S4Vectors::queryHits(hits)]
  # Limit UI payload to 500 overlapping features sorted by start
  if (length(ov_gr) > 0L) {
    ov_gr <- ov_gr[order(GenomicRanges::start(ov_gr))]
  }
  max_ret <- min(length(ov_gr), 500L)
  ov_list <- if (max_ret > 0L) {
    mc <- S4Vectors::mcols(ov_gr[seq_len(max_ret)])
    ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", max_ret)
    names_col <- if ("Name" %in% colnames(mc)) as.character(mc$Name) else rep("", max_ret)
    lapply(seq_len(max_ret), function(i) {
      f <- ov_gr[i]
      st <- as.character(GenomicRanges::strand(f))
      if (st == "*") st <- "."
      list(
        id = if (is.na(ids[i])) "" else ids[i],
        name = if (is.na(names_col[i])) "" else names_col[i],
        type = as.character(mc$type[i]),
        seqId = seq_id,
        start = as.integer(GenomicRanges::start(f)),
        end = as.integer(GenomicRanges::end(f)),
        strand = st,
        length = as.integer(GenomicRanges::width(f))
      )
    })
  } else {
    list()
  }

  list(
    seqId = seq_id,
    chromLength = len,
    totalGenesOnChrom = length(gene_gr),
    regionStart = region_start,
    regionEnd = region_end,
    totalOverlapping = length(ov_gr),
    densityBins = density_bins,
    overlappingFeatures = ov_list
  )
}

