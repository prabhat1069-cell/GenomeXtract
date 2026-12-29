# feature_extraction.R - Gene-associated & sub-gene feature extraction, coordinate tables, XLSX, and ZIP packaging

gx_clamp_range <- function(st, en, seq_len) {
  clipped <- FALSE
  clip_parts <- character(0)
  orig_st <- st
  orig_en <- en
  if (st < 1L) {
    clipped <- TRUE
    clip_parts <- c(clip_parts, sprintf("start clamped %d->1", orig_st))
    st <- 1L
  }
  if (en > seq_len) {
    clipped <- TRUE
    clip_parts <- c(clip_parts, sprintf("end clamped %d->%d", orig_en, seq_len))
    en <- as.integer(seq_len)
  }
  list(
    start = as.integer(st),
    end = as.integer(en),
    clipped = clipped,
    clipDetails = paste(clip_parts, collapse = "; ")
  )
}

gx_extract_region_vec <- function(fa, seqid, st, en, strand_str) {
  q_strand <- if (identical(strand_str, "-")) "-" else "+"
  gr <- GenomicRanges::GRanges(
    seqnames = seqid,
    ranges = IRanges::IRanges(start = as.integer(st), end = as.integer(en)),
    strand = q_strand
  )
  Biostrings::getSeq(fa, gr)[[1]]
}

gx_extract_gene_flanks_from_gr <- function(fa_ctx,
                                           gr_genes,
                                           tx_map_by_gene = list(),
                                           upstream_bp = 2000L,
                                           downstream_bp = 2000L,
                                           include_header_meta = TRUE) {
  fa <- fa_ctx$fa
  seq_lens <- fa_ctx$seqlengths

  up_seqs <- list()
  up_headers <- character(0)
  flank_seqs <- list()
  flank_headers <- character(0)
  qc_records <- list()
  warnings <- character(0)

  if (length(gr_genes) == 0L) {
    return(list(
      upstreamSequences = Biostrings::DNAStringSet(),
      flankSequences = Biostrings::DNAStringSet(),
      qcRecords = qc_records,
      warnings = warnings
    ))
  }

  mc <- S4Vectors::mcols(gr_genes)
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_genes))

  for (i in seq_along(gr_genes)) {
    sid <- as.character(GenomicRanges::seqnames(gr_genes)[i])
    st <- as.integer(GenomicRanges::start(gr_genes)[i])
    en <- as.integer(GenomicRanges::end(gr_genes)[i])
    strand_raw <- as.character(GenomicRanges::strand(gr_genes)[i])
    strand_str <- if (strand_raw == "*") "+" else strand_raw
    gid <- if (!is.na(ids[i]) && nzchar(ids[i])) ids[i] else paste0("gene_", sid, "_", st, "_", en)
    tid <- if (!is.null(tx_map_by_gene[[gid]])) tx_map_by_gene[[gid]][1] else "NA"

    if (!(sid %in% names(seq_lens))) {
      msg <- sprintf("Gene %s skipped for flanks: seqid '%s' not found in FASTA.", gid, sid)
      warnings <- c(warnings, msg)
      next
    }
    slen <- as.integer(seq_lens[[sid]])
    if (is.na(st) || is.na(en) || st < 1L || en < st || en > slen) {
      next
    }

    # Upstream + gene body
    if (identical(strand_str, "-")) {
      raw_up_st <- st
      raw_up_en <- en + as.integer(upstream_bp)
      raw_fl_st <- st - as.integer(downstream_bp)
      raw_fl_en <- en + as.integer(upstream_bp)
    } else {
      raw_up_st <- st - as.integer(upstream_bp)
      raw_up_en <- en
      raw_fl_st <- st - as.integer(upstream_bp)
      raw_fl_en <- en + as.integer(downstream_bp)
    }

    up_clamped <- gx_clamp_range(raw_up_st, raw_up_en, slen)
    fl_clamped <- gx_clamp_range(raw_fl_st, raw_fl_en, slen)

    if (up_clamped$start <= up_clamped$end) {
      dna_up <- gx_extract_region_vec(fa, sid, up_clamped$start, up_clamped$end, strand_str)
      hdr_up <- if (isTRUE(include_header_meta)) {
        sprintf("gene:%s|type:gene_with_upstream_%dbp|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                if (nzchar(tid) && tid != "NA") paste0(gid, "_", tid) else gid,
                as.integer(upstream_bp), sid, up_clamped$start, up_clamped$end, strand_str,
                as.integer(upstream_bp), as.integer(downstream_bp))
      } else {
        gid
      }
      up_seqs[[length(up_seqs) + 1L]] <- dna_up
      up_headers <- c(up_headers, hdr_up)
      if (up_clamped$clipped) {
        warnings <- c(warnings, sprintf("Gene %s upstream_2kb clipped: %s", gid, up_clamped$clipDetails))
      }
      qc_records[[length(qc_records) + 1L]] <- list(
        geneId = gid, transcriptId = tid, featureType = "gene_with_upstream",
        seqId = sid, start = up_clamped$start, end = up_clamped$end, strand = strand_str,
        length = as.integer(Biostrings::nchar(dna_up)),
        status = if (up_clamped$clipped) "warning" else "success",
        clipped = up_clamped$clipped,
        clipDetails = up_clamped$clipDetails,
        message = if (up_clamped$clipped) up_clamped$clipDetails else ""
      )
    }

    if (fl_clamped$start <= fl_clamped$end) {
      dna_fl <- gx_extract_region_vec(fa, sid, fl_clamped$start, fl_clamped$end, strand_str)
      hdr_fl <- if (isTRUE(include_header_meta)) {
        sprintf("gene:%s|type:gene_with_flanks|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                if (nzchar(tid) && tid != "NA") paste0(gid, "_", tid) else gid,
                sid, fl_clamped$start, fl_clamped$end, strand_str,
                as.integer(upstream_bp), as.integer(downstream_bp))
      } else {
        gid
      }
      flank_seqs[[length(flank_seqs) + 1L]] <- dna_fl
      flank_headers <- c(flank_headers, hdr_fl)
      if (fl_clamped$clipped) {
        warnings <- c(warnings, sprintf("Gene %s flanks clipped: %s", gid, fl_clamped$clipDetails))
      }
      qc_records[[length(qc_records) + 1L]] <- list(
        geneId = gid, transcriptId = tid, featureType = "gene_with_flanks",
        seqId = sid, start = fl_clamped$start, end = fl_clamped$end, strand = strand_str,
        length = as.integer(Biostrings::nchar(dna_fl)),
        status = if (fl_clamped$clipped) "warning" else "success",
        clipped = fl_clamped$clipped,
        clipDetails = fl_clamped$clipDetails,
        message = if (fl_clamped$clipped) fl_clamped$clipDetails else ""
      )
    }
  }

  to_dna_set <- function(seq_list, hdrs) {
    if (length(seq_list) == 0L) return(Biostrings::DNAStringSet())
    ds <- Biostrings::DNAStringSet(seq_list)
    names(ds) <- hdrs
    ds
  }

  list(
    upstreamSequences = to_dna_set(up_seqs, up_headers),
    flankSequences = to_dna_set(flank_seqs, flank_headers),
    qcRecords = qc_records,
    warnings = warnings
  )
}

gx_extract_subgene_features <- function(fa_ctx,
                                        gr_all,
                                        target_tx_indices,
                                        promoter_bp = 2000L,
                                        upstream_bp = 2000L,
                                        downstream_bp = 2000L,
                                        include_header_meta = TRUE) {
  fa <- fa_ctx$fa
  seq_lens <- fa_ctx$seqlengths

  mc <- S4Vectors::mcols(gr_all)
  types <- tolower(as.character(mc$type))
  ids <- if ("ID" %in% colnames(mc)) as.character(mc$ID) else rep("", length(gr_all))
  parents_col <- if ("Parent" %in% colnames(mc)) mc$Parent else vector("list", length(gr_all))

  exon_idx <- which(types == "exon")
  utr5_idx <- which(types %in% c("five_prime_utr", "5utr", "5_prime_utr"))
  utr3_idx <- which(types %in% c("three_prime_utr", "3utr", "3_prime_utr"))

  target_tids <- ifelse(!is.na(ids[target_tx_indices]) & nzchar(ids[target_tx_indices]),
                        ids[target_tx_indices], paste0("tx_", target_tx_indices))

  map_children <- function(feat_idx_vec) {
    if (length(feat_idx_vec) == 0L || length(target_tids) == 0L) return(list())
    pairs <- gx_extract_parent_pairs(parents_col, feat_idx_vec)
    keep <- pairs$parentId %in% target_tids
    if (!any(keep)) return(list())
    split(pairs$featIdx[keep], pairs$parentId[keep])
  }

  tx_to_exons <- map_children(exon_idx)
  tx_to_utr5 <- map_children(utr5_idx)
  tx_to_utr3 <- map_children(utr3_idx)

  prom_seqs <- list(); prom_hdrs <- character(0)
  exon_seqs <- list(); exon_hdrs <- character(0)
  intron_seqs <- list(); intron_hdrs <- character(0)
  utr5_seqs <- list(); utr5_hdrs <- character(0)
  utr3_seqs <- list(); utr3_hdrs <- character(0)

  coord_rows <- list()
  qc_records <- list()
  warnings <- character(0)

  add_coord_row <- function(gid, tid, ftype, sid, st, en, strand_str, len, exon_num = NA_integer_, parent_id = "NA") {
    coord_rows[[length(coord_rows) + 1L]] <<- list(
      gene_id = gid,
      transcript_id = tid,
      feature_type = ftype,
      chr = sid,
      start = as.integer(st),
      end = as.integer(en),
      strand = strand_str,
      length = as.integer(len),
      exon_number = if (is.na(exon_num)) "NA" else as.character(exon_num),
      parent = if (is.null(parent_id) || !nzchar(parent_id)) "NA" else as.character(parent_id)
    )
  }

  for (ti in target_tx_indices) {
    tid <- if (!is.na(ids[ti]) && nzchar(ids[ti])) ids[ti] else paste0("tx_", ti)
    pars <- gx_all_parents(parents_col[[ti]])
    gid <- if (length(pars) > 0L) pars[1] else tid
    sid <- as.character(GenomicRanges::seqnames(gr_all)[ti])
    t_st <- as.integer(GenomicRanges::start(gr_all)[ti])
    t_en <- as.integer(GenomicRanges::end(gr_all)[ti])
    t_strand <- as.character(GenomicRanges::strand(gr_all)[ti])
    if (t_strand == "*") t_strand <- "+"

    if (!(sid %in% names(seq_lens))) {
      next
    }
    slen <- as.integer(seq_lens[[sid]])

    # 1. Promoter (strand-aware upstream of TSS)
    if (identical(t_strand, "-")) {
      raw_p_st <- t_en + 1L
      raw_p_en <- t_en + as.integer(promoter_bp)
    } else {
      raw_p_st <- t_st - as.integer(promoter_bp)
      raw_p_en <- t_st - 1L
    }
    p_clamped <- gx_clamp_range(raw_p_st, raw_p_en, slen)
    if (p_clamped$start <= p_clamped$end && p_clamped$end >= 1L && p_clamped$start <= slen) {
      dna_p <- gx_extract_region_vec(fa, sid, p_clamped$start, p_clamped$end, t_strand)
      hdr_p <- if (isTRUE(include_header_meta)) {
        sprintf("gene:%s_%s|type:promoter|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                gid, tid, sid, p_clamped$start, p_clamped$end, t_strand,
                as.integer(upstream_bp), as.integer(downstream_bp))
      } else {
        paste0(tid, "_promoter")
      }
      prom_seqs[[length(prom_seqs) + 1L]] <- dna_p
      prom_hdrs <- c(prom_hdrs, hdr_p)
      if (p_clamped$clipped) {
        warnings <- c(warnings, sprintf("Promoter for %s clipped: %s", tid, p_clamped$clipDetails))
      }
      add_coord_row(gid, tid, "promoter", sid, p_clamped$start, p_clamped$end, t_strand, Biostrings::nchar(dna_p), NA_integer_, tid)
      qc_records[[length(qc_records) + 1L]] <- list(
        geneId = gid, transcriptId = tid, featureType = "promoter",
        seqId = sid, start = p_clamped$start, end = p_clamped$end, strand = t_strand,
        length = as.integer(Biostrings::nchar(dna_p)),
        status = if (p_clamped$clipped) "warning" else "success",
        clipped = p_clamped$clipped,
        clipDetails = p_clamped$clipDetails,
        message = if (p_clamped$clipped) p_clamped$clipDetails else ""
      )
    }

    # 2. Exons & Introns (5'->3' ordered)
    e_rows <- tx_to_exons[[tid]]
    if (!is.null(e_rows) && length(e_rows) > 0L) {
      e_gr <- gr_all[e_rows]
      e_sids <- as.character(GenomicRanges::seqnames(e_gr))
      e_sts <- as.integer(GenomicRanges::start(e_gr))
      e_ens <- as.integer(GenomicRanges::end(e_gr))
      valid_e <- which(e_sids == sid & !is.na(e_sts) & !is.na(e_ens) & e_sts >= 1L & e_ens >= e_sts & e_ens <= slen)
      if (length(valid_e) > 0L) {
        e_gr <- e_gr[valid_e]
        e_sts <- e_sts[valid_e]
        e_ens <- e_ens[valid_e]
        ord <- order(e_sts, decreasing = identical(t_strand, "-"))
        e_gr <- e_gr[ord]
        e_sts <- e_sts[ord]
        e_ens <- e_ens[ord]

        for (k in seq_along(e_gr)) {
          dna_e <- gx_extract_region_vec(fa, sid, e_sts[k], e_ens[k], t_strand)
          hdr_e <- if (isTRUE(include_header_meta)) {
            sprintf("gene:%s_%s|feature:exon%d|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                    gid, tid, k, sid, e_sts[k], e_ens[k], t_strand,
                    as.integer(upstream_bp), as.integer(downstream_bp))
          } else {
            sprintf("%s_exon%d", tid, k)
          }
          exon_seqs[[length(exon_seqs) + 1L]] <- dna_e
          exon_hdrs <- c(exon_hdrs, hdr_e)
          add_coord_row(gid, tid, "exon", sid, e_sts[k], e_ens[k], t_strand, Biostrings::nchar(dna_e), k, tid)
        }

        # Introns between consecutive genomic exons
        if (length(e_sts) >= 2L) {
          g_ord <- order(e_sts, e_ens)
          g_sts <- e_sts[g_ord]
          g_ens <- e_ens[g_ord]
          intron_intervals <- list()
          for (j in seq_len(length(g_sts) - 1L)) {
            in_st <- g_ens[j] + 1L
            in_en <- g_sts[j + 1L] - 1L
            if (in_st <= in_en) {
              intron_intervals[[length(intron_intervals) + 1L]] <- c(in_st, in_en)
            }
          }
          if (length(intron_intervals) > 0L) {
            if (identical(t_strand, "-")) {
              intron_intervals <- rev(intron_intervals)
            }
            for (k in seq_along(intron_intervals)) {
              in_st <- intron_intervals[[k]][1]
              in_en <- intron_intervals[[k]][2]
              dna_i <- gx_extract_region_vec(fa, sid, in_st, in_en, t_strand)
              hdr_i <- if (isTRUE(include_header_meta)) {
                sprintf("gene:%s_%s|feature:intron%d|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                        gid, tid, k, sid, in_st, in_en, t_strand,
                        as.integer(upstream_bp), as.integer(downstream_bp))
              } else {
                sprintf("%s_intron%d", tid, k)
              }
              intron_seqs[[length(intron_seqs) + 1L]] <- dna_i
              intron_hdrs <- c(intron_hdrs, hdr_i)
              add_coord_row(gid, tid, "intron", sid, in_st, in_en, t_strand, Biostrings::nchar(dna_i), k, tid)
            }
          }
        }
      }
    }

    # 3. 5' UTR & 3' UTR
    extract_utr_list <- function(u_rows, ftype_label, seq_acc, hdr_acc) {
      if (is.null(u_rows) || length(u_rows) == 0L) return(list(seqs = seq_acc, hdrs = hdr_acc))
      u_gr <- gr_all[u_rows]
      u_sids <- as.character(GenomicRanges::seqnames(u_gr))
      u_sts <- as.integer(GenomicRanges::start(u_gr))
      u_ens <- as.integer(GenomicRanges::end(u_gr))
      valid_u <- which(u_sids == sid & !is.na(u_sts) & !is.na(u_ens) & u_sts >= 1L & u_ens >= u_sts & u_ens <= slen)
      if (length(valid_u) == 0L) return(list(seqs = seq_acc, hdrs = hdr_acc))
      u_sts <- u_sts[valid_u]
      u_ens <- u_ens[valid_u]
      ord <- order(u_sts, u_ens, decreasing = identical(t_strand, "-"))
      u_sts <- u_sts[ord]
      u_ens <- u_ens[ord]
      for (k in seq_along(u_sts)) {
        dna_u <- gx_extract_region_vec(fa, sid, u_sts[k], u_ens[k], t_strand)
        hdr_u <- if (isTRUE(include_header_meta)) {
          sprintf("gene:%s_%s|feature:%s%d|%s:%d-%d(%s)|upstream=%dbp|downstream=%dbp",
                  gid, tid, ftype_label, k, sid, u_sts[k], u_ens[k], t_strand,
                  as.integer(upstream_bp), as.integer(downstream_bp))
        } else {
          sprintf("%s_%s_%d", tid, ftype_label, k)
        }
        seq_acc[[length(seq_acc) + 1L]] <- dna_u
        hdr_acc <- c(hdr_acc, hdr_u)
        add_coord_row(gid, tid, ftype_label, sid, u_sts[k], u_ens[k], t_strand, Biostrings::nchar(dna_u), k, tid)
      }
      list(seqs = seq_acc, hdrs = hdr_acc)
    }

    u5_res <- extract_utr_list(tx_to_utr5[[tid]], "five_prime_UTR", utr5_seqs, utr5_hdrs)
    utr5_seqs <- u5_res$seqs; utr5_hdrs <- u5_res$hdrs
    u3_res <- extract_utr_list(tx_to_utr3[[tid]], "three_prime_UTR", utr3_seqs, utr3_hdrs)
    utr3_seqs <- u3_res$seqs; utr3_hdrs <- u3_res$hdrs
  }

  to_dna_set <- function(seq_list, hdrs) {
    if (length(seq_list) == 0L) return(Biostrings::DNAStringSet())
    ds <- Biostrings::DNAStringSet(seq_list)
    names(ds) <- hdrs
    ds
  }

  list(
    promoters = to_dna_set(prom_seqs, prom_hdrs),
    exons = to_dna_set(exon_seqs, exon_hdrs),
    introns = to_dna_set(intron_seqs, intron_hdrs),
    fivePrimeUtr = to_dna_set(utr5_seqs, utr5_hdrs),
    threePrimeUtr = to_dna_set(utr3_seqs, utr3_hdrs),
    coordRows = coord_rows,
    qcRecords = qc_records,
    warnings = warnings
  )
}

gx_create_zip_archive <- function(source_dir, zip_path) {
  dir.create(dirname(zip_path), recursive = TRUE, showWarnings = FALSE)
  if (file.exists(zip_path)) unlink(zip_path, force = TRUE)

  if (requireNamespace("zip", quietly = TRUE)) {
    old_wd <- getwd()
    on.exit(setwd(old_wd), add = TRUE)
    setwd(dirname(source_dir))
    zip::zipr(zipfile = zip_path, files = basename(source_dir))
    return(file.exists(zip_path))
  }

  zip_bin <- Sys.which("zip")
  if (nzchar(zip_bin)) {
    old_wd <- getwd()
    on.exit(setwd(old_wd), add = TRUE)
    setwd(dirname(source_dir))
    status <- system2(zip_bin, c("-rq", zip_path, basename(source_dir)))
    return(status == 0L && file.exists(zip_path))
  }

  if (.Platform$OS.type == "windows") {
    src_norm <- normalizePath(source_dir, winslash = "\\", mustWork = TRUE)
    dst_norm <- normalizePath(zip_path, winslash = "\\", mustWork = FALSE)
    ps_cmd <- sprintf(
      "Compress-Archive -Path '%s' -DestinationPath '%s' -Force",
      gsub("'", "''", src_norm),
      gsub("'", "''", dst_norm)
    )
    status <- system2("powershell", c("-NoProfile", "-NonInteractive", "-Command", ps_cmd),
                      stdout = FALSE, stderr = FALSE)
    return(status == 0L && file.exists(zip_path))
  }

  FALSE
}

gx_xml_escape <- function(x) {
  x <- as.character(x)
  x[is.na(x)] <- ""
  x <- gsub("&", "&amp;", x, fixed = TRUE)
  x <- gsub("<", "&lt;", x, fixed = TRUE)
  x <- gsub(">", "&gt;", x, fixed = TRUE)
  x <- gsub('"', "&quot;", x, fixed = TRUE)
  x <- gsub("'", "&apos;", x, fixed = TRUE)
  x
}

gx_col_letter <- function(idx) {
  res <- ""
  n <- as.integer(idx)
  while (n > 0L) {
    rem <- (n - 1L) %% 26L
    res <- paste0(LETTERS[rem + 1L], res)
    n <- (n - 1L) %/% 26L
  }
  res
}

gx_write_xlsx <- function(df, xlsx_path, sheet_name = "Coordinates") {
  dir.create(dirname(xlsx_path), recursive = TRUE, showWarnings = FALSE)
  if (requireNamespace("writexl", quietly = TRUE)) {
    writexl::write_xlsx(stats::setNames(list(df), sheet_name), path = xlsx_path)
    return(file.exists(xlsx_path))
  }
  if (requireNamespace("openxlsx", quietly = TRUE)) {
    openxlsx::write.xlsx(df, file = xlsx_path, sheetName = sheet_name, overwrite = TRUE)
    return(file.exists(xlsx_path))
  }

  # Minimal dependency-free OpenXML .xlsx generator
  tmp_dir <- tempfile("gx_xlsx_")
  dir.create(file.path(tmp_dir, "_rels"), recursive = TRUE, showWarnings = FALSE)
  dir.create(file.path(tmp_dir, "xl", "_rels"), recursive = TRUE, showWarnings = FALSE)
  dir.create(file.path(tmp_dir, "xl", "worksheets"), recursive = TRUE, showWarnings = FALSE)
  on.exit(unlink(tmp_dir, recursive = TRUE, force = TRUE), add = TRUE)

  writeLines(c(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '</Types>'
  ), file.path(tmp_dir, "[Content_Types].xml"), useBytes = TRUE)

  writeLines(c(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>'
  ), file.path(tmp_dir, "_rels", ".rels"), useBytes = TRUE)

  writeLines(c(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '  <sheets>',
    sprintf('    <sheet name="%s" sheetId="1" r:id="rId1"/>', gx_xml_escape(sheet_name)),
    '  </sheets>',
    '</workbook>'
  ), file.path(tmp_dir, "xl", "workbook.xml"), useBytes = TRUE)

  writeLines(c(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '</Relationships>'
  ), file.path(tmp_dir, "xl", "_rels", "workbook.xml.rels"), useBytes = TRUE)

  cols <- colnames(df)
  n_cols <- length(cols)
  n_rows <- nrow(df)

  build_row_xml <- function(row_idx, vals, is_numeric = rep(FALSE, length(vals))) {
    cells <- character(length(vals))
    for (ci in seq_along(vals)) {
      ref <- paste0(gx_col_letter(ci), row_idx)
      v <- vals[[ci]]
      if (is_numeric[ci] && !is.na(v) && nzchar(as.character(v))) {
        cells[ci] <- sprintf('<c r="%s"><v>%s</v></c>', ref, as.character(v))
      } else {
        cells[ci] <- sprintf('<c r="%s" t="inlineStr"><is><t>%s</t></is></c>', ref, gx_xml_escape(v))
      }
    }
    sprintf('<row r="%d">%s</row>', row_idx, paste(cells, collapse = ""))
  }

  row_xmls <- character(n_rows + 1L)
  row_xmls[1L] <- build_row_xml(1L, as.list(cols))
  num_flags <- vapply(df, is.numeric, logical(1))
  if (n_rows > 0L) {
    for (ri in seq_len(n_rows)) {
      vals <- lapply(seq_len(n_cols), function(ci) df[ri, ci])
      row_xmls[ri + 1L] <- build_row_xml(ri + 1L, vals, num_flags)
    }
  }

  sheet_xml <- c(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <sheetData>',
    paste0("    ", row_xmls),
    '  </sheetData>',
    '</worksheet>'
  )
  writeLines(sheet_xml, file.path(tmp_dir, "xl", "worksheets", "sheet1.xml"), useBytes = TRUE)

  # Zip contents of tmp_dir into xlsx_path
  if (file.exists(xlsx_path)) unlink(xlsx_path, force = TRUE)
  if (.Platform$OS.type == "windows") {
    src_glob <- paste0(normalizePath(tmp_dir, winslash = "\\", mustWork = TRUE), "\\*")
    dst_norm <- normalizePath(xlsx_path, winslash = "\\", mustWork = FALSE)
    tmp_zip <- paste0(dst_norm, ".zip")
    ps_cmd <- sprintf(
      "Compress-Archive -Path '%s' -DestinationPath '%s' -Force; Move-Item -Path '%s' -Destination '%s' -Force",
      gsub("'", "''", src_glob),
      gsub("'", "''", tmp_zip),
      gsub("'", "''", tmp_zip),
      gsub("'", "''", dst_norm)
    )
    status <- system2("powershell", c("-NoProfile", "-NonInteractive", "-Command", ps_cmd),
                      stdout = FALSE, stderr = FALSE)
    return(status == 0L && file.exists(xlsx_path))
  }
  zip_bin <- Sys.which("zip")
  if (nzchar(zip_bin)) {
    old_wd <- getwd()
    on.exit(setwd(old_wd), add = TRUE)
    setwd(tmp_dir)
    status <- system2(zip_bin, c("-rq", normalizePath(xlsx_path, mustWork = FALSE), "."))
    return(status == 0L && file.exists(xlsx_path))
  }
  FALSE
}
