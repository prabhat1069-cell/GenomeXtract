# report_generation.R - Write FASTA outputs, coordinate tables (CSV/XLSX), QC reports, and optional ZIP archive

gx_write_extraction_outputs <- function(output_dir,
                                        project_name,
                                        assembly_version,
                                        gene_res = NULL,
                                        tx_res = NULL,
                                        cds_res = NULL,
                                        prot_res = NULL,
                                        flank_res = NULL,
                                        subfeat_res = NULL,
                                        annotation_qc = NULL,
                                        missing_genes = character(0),
                                        requested_genes_count = 0L,
                                        run_params = list(),
                                        make_zip = FALSE,
                                        duration_ms = 0) {
  dir.create(output_dir, recursive = TRUE, showWarnings = FALSE)

  dir_gene_seq  <- file.path(output_dir, "01_Gene_Sequences")
  dir_feat_seq  <- file.path(output_dir, "02_Feature_Sequences")
  dir_gene_crd  <- file.path(output_dir, "03_Gene_Coordinates")
  dir_feat_crd  <- file.path(output_dir, "04_Feature_Coordinates")
  dir_qc        <- file.path(output_dir, "05_QC")
  for (d in c(dir_gene_seq, dir_feat_seq, dir_gene_crd, dir_feat_crd, dir_qc)) {
    dir.create(d, recursive = TRUE, showWarnings = FALSE)
  }

  write_fasta_if_any <- function(dna_set, path_str) {
    if (!is.null(dna_set) && length(dna_set) > 0L) {
      Biostrings::writeXStringSet(dna_set, filepath = path_str)
      return(path_str)
    }
    NULL
  }

  # Backward-compatible root FASTAs
  gene_fa <- write_fasta_if_any(if (!is.null(gene_res)) gene_res$sequences else NULL, file.path(output_dir, "genes.fasta"))
  tx_fa   <- write_fasta_if_any(if (!is.null(tx_res)) tx_res$sequences else NULL, file.path(output_dir, "transcripts.fasta"))
  cds_fa  <- write_fasta_if_any(if (!is.null(cds_res)) cds_res$sequences else NULL, file.path(output_dir, "cds.fasta"))
  prot_fa <- write_fasta_if_any(if (!is.null(prot_res)) prot_res$sequences else NULL, file.path(output_dir, "proteins.fasta"))

  # 01_Gene_Sequences
  gene_body_fa <- write_fasta_if_any(if (!is.null(gene_res)) gene_res$sequences else NULL, file.path(dir_gene_seq, "gene_body.fasta"))
  gene_up_fa   <- write_fasta_if_any(if (!is.null(flank_res)) flank_res$upstreamSequences else NULL, file.path(dir_gene_seq, "gene_with_upstream_2kb.fasta"))
  gene_fl_fa   <- write_fasta_if_any(if (!is.null(flank_res)) flank_res$flankSequences else NULL, file.path(dir_gene_seq, "gene_with_flanks.fasta"))

  # 02_Feature_Sequences
  prom_fa   <- write_fasta_if_any(if (!is.null(subfeat_res)) subfeat_res$promoters else NULL, file.path(dir_feat_seq, "promoters.fasta"))
  exon_fa   <- write_fasta_if_any(if (!is.null(subfeat_res)) subfeat_res$exons else NULL, file.path(dir_feat_seq, "exons.fasta"))
  intron_fa <- write_fasta_if_any(if (!is.null(subfeat_res)) subfeat_res$introns else NULL, file.path(dir_feat_seq, "introns.fasta"))
  feat_cds_fa <- write_fasta_if_any(if (!is.null(cds_res)) cds_res$sequences else NULL, file.path(dir_feat_seq, "CDS.fasta"))
  utr5_fa   <- write_fasta_if_any(if (!is.null(subfeat_res)) subfeat_res$fivePrimeUtr else NULL, file.path(dir_feat_seq, "five_prime_UTR.fasta"))
  utr3_fa   <- write_fasta_if_any(if (!is.null(subfeat_res)) subfeat_res$threePrimeUtr else NULL, file.path(dir_feat_seq, "three_prime_UTR.fasta"))

  # Combine all record rows into backward-compatible annotation_summary.csv
  all_recs <- c(
    if (!is.null(gene_res)) gene_res$records else list(),
    if (!is.null(tx_res)) tx_res$records else list(),
    if (!is.null(cds_res)) cds_res$records else list(),
    if (!is.null(prot_res)) prot_res$records else list()
  )

  csv_path <- file.path(output_dir, "annotation_summary.csv")
  if (length(all_recs) > 0L) {
    df <- data.frame(
      feature_id = vapply(all_recs, function(r) as.character(r$featureId), character(1)),
      feature_name = vapply(all_recs, function(r) as.character(r$featureName), character(1)),
      gene_id = vapply(all_recs, function(r) as.character(r$geneId), character(1)),
      type = vapply(all_recs, function(r) as.character(r$type), character(1)),
      seqid = vapply(all_recs, function(r) as.character(r$seqId), character(1)),
      start = vapply(all_recs, function(r) as.integer(r$start), integer(1)),
      end = vapply(all_recs, function(r) as.integer(r$end), integer(1)),
      strand = vapply(all_recs, function(r) as.character(r$strand), character(1)),
      length = vapply(all_recs, function(r) as.integer(r$length), integer(1)),
      status = vapply(all_recs, function(r) as.character(r$status), character(1)),
      warning = vapply(all_recs, function(r) if (is.null(r$warning)) "" else as.character(r$warning), character(1)),
      stringsAsFactors = FALSE
    )
    utils::write.csv(df, file = csv_path, row.names = FALSE)
  } else {
    writeLines("feature_id,feature_name,gene_id,type,seqid,start,end,strand,length,status,warning", csv_path)
  }

  # 03_Gene_Coordinates (CSV + XLSX)
  gene_recs <- if (!is.null(gene_res)) gene_res$records else list()
  gene_coord_df <- if (length(gene_recs) > 0L) {
    data.frame(
      gene_id = vapply(gene_recs, function(r) as.character(r$geneId), character(1)),
      transcript_id = rep("NA", length(gene_recs)),
      feature_type = rep("gene", length(gene_recs)),
      chr = vapply(gene_recs, function(r) as.character(r$seqId), character(1)),
      start = vapply(gene_recs, function(r) as.integer(r$start), integer(1)),
      end = vapply(gene_recs, function(r) as.integer(r$end), integer(1)),
      strand = vapply(gene_recs, function(r) as.character(r$strand), character(1)),
      length = vapply(gene_recs, function(r) as.integer(r$length), integer(1)),
      exon_number = rep("NA", length(gene_recs)),
      parent = rep("NA", length(gene_recs)),
      stringsAsFactors = FALSE
    )
  } else {
    data.frame(
      gene_id = character(0), transcript_id = character(0), feature_type = character(0),
      chr = character(0), start = integer(0), end = integer(0), strand = character(0),
      length = integer(0), exon_number = character(0), parent = character(0),
      stringsAsFactors = FALSE
    )
  }
  gene_coord_csv <- file.path(dir_gene_crd, "gene_coordinates.csv")
  gene_coord_xlsx <- file.path(dir_gene_crd, "gene_coordinates.xlsx")
  utils::write.csv(gene_coord_df, file = gene_coord_csv, row.names = FALSE)
  if (exists("gx_write_xlsx")) {
    tryCatch(gx_write_xlsx(gene_coord_df, gene_coord_xlsx, sheet_name = "Gene_Coordinates"), error = function(e) NULL)
  }

  # 04_Feature_Coordinates (CSV + XLSX)
  feat_rows <- if (!is.null(subfeat_res) && length(subfeat_res$coordRows) > 0L) subfeat_res$coordRows else list()
  tx_cds_rows <- list()
  if (!is.null(tx_res) && length(tx_res$records) > 0L) {
    for (r in tx_res$records) {
      tx_cds_rows[[length(tx_cds_rows) + 1L]] <- list(
        gene_id = as.character(r$geneId), transcript_id = as.character(r$featureId),
        feature_type = "transcript", chr = as.character(r$seqId),
        start = as.integer(r$start), end = as.integer(r$end), strand = as.character(r$strand),
        length = as.integer(r$length), exon_number = "NA", parent = as.character(r$geneId)
      )
    }
  }
  if (!is.null(cds_res) && length(cds_res$records) > 0L) {
    for (r in cds_res$records) {
      if (r$length > 0L) {
        tx_cds_rows[[length(tx_cds_rows) + 1L]] <- list(
          gene_id = as.character(r$geneId), transcript_id = as.character(r$featureId),
          feature_type = "CDS", chr = as.character(r$seqId),
          start = as.integer(r$start), end = as.integer(r$end), strand = as.character(r$strand),
          length = as.integer(r$length), exon_number = "NA", parent = as.character(r$featureId)
        )
      }
    }
  }
  all_feat_rows <- c(tx_cds_rows, feat_rows)
  feat_coord_df <- if (length(all_feat_rows) > 0L) {
    data.frame(
      gene_id = vapply(all_feat_rows, function(r) as.character(r$gene_id), character(1)),
      transcript_id = vapply(all_feat_rows, function(r) as.character(r$transcript_id), character(1)),
      feature_type = vapply(all_feat_rows, function(r) as.character(r$feature_type), character(1)),
      chr = vapply(all_feat_rows, function(r) as.character(r$chr), character(1)),
      start = vapply(all_feat_rows, function(r) as.integer(r$start), integer(1)),
      end = vapply(all_feat_rows, function(r) as.integer(r$end), integer(1)),
      strand = vapply(all_feat_rows, function(r) as.character(r$strand), character(1)),
      length = vapply(all_feat_rows, function(r) as.integer(r$length), integer(1)),
      exon_number = vapply(all_feat_rows, function(r) as.character(r$exon_number), character(1)),
      parent = vapply(all_feat_rows, function(r) as.character(r$parent), character(1)),
      stringsAsFactors = FALSE
    )
  } else {
    data.frame(
      gene_id = character(0), transcript_id = character(0), feature_type = character(0),
      chr = character(0), start = integer(0), end = integer(0), strand = character(0),
      length = integer(0), exon_number = character(0), parent = character(0),
      stringsAsFactors = FALSE
    )
  }
  feat_coord_csv <- file.path(dir_feat_crd, "feature_coordinates.csv")
  feat_coord_xlsx <- file.path(dir_feat_crd, "feature_coordinates.xlsx")
  utils::write.csv(feat_coord_df, file = feat_coord_csv, row.names = FALSE)
  if (exists("gx_write_xlsx")) {
    tryCatch(gx_write_xlsx(feat_coord_df, feat_coord_xlsx, sheet_name = "Feature_Coordinates"), error = function(e) NULL)
  }

  # 05_QC: annotation_QC.csv, extraction_QC.csv, warnings.csv, qc_summary.txt
  ann_qc_csv <- file.path(dir_qc, "annotation_QC.csv")
  if (!is.null(annotation_qc)) {
    ann_df <- data.frame(
      metric = c(
        "total_annotation_records", "genes_identified", "transcripts_identified",
        "exons_identified", "cds_identified", "utrs_identified",
        "invalid_coordinates", "out_of_bounds_coordinates", "missing_parent_attributes"
      ),
      value = as.integer(c(
        annotation_qc$totalRecords, annotation_qc$genesIdentified, annotation_qc$transcriptsIdentified,
        annotation_qc$exonsIdentified, annotation_qc$cdsIdentified, annotation_qc$utrsIdentified,
        annotation_qc$invalidCoordinates, annotation_qc$outOfBounds, annotation_qc$missingParents
      )),
      status = c(
        "INFO", "INFO", "INFO", "INFO", "INFO", "INFO",
        if (annotation_qc$invalidCoordinates > 0L) "WARNING" else "PASS",
        if (annotation_qc$outOfBounds > 0L) "WARNING" else "PASS",
        if (annotation_qc$missingParents > 0L) "WARNING" else "PASS"
      ),
      stringsAsFactors = FALSE
    )
    utils::write.csv(ann_df, file = ann_qc_csv, row.names = FALSE)
  } else {
    writeLines("metric,value,status", ann_qc_csv)
  }

  ext_qc_recs <- c(
    if (!is.null(flank_res)) flank_res$qcRecords else list(),
    if (!is.null(subfeat_res)) subfeat_res$qcRecords else list()
  )
  ext_qc_csv <- file.path(dir_qc, "extraction_QC.csv")
  if (length(ext_qc_recs) > 0L || length(all_recs) > 0L) {
    rows_main <- if (length(all_recs) > 0L) {
      data.frame(
        gene_id = vapply(all_recs, function(r) as.character(r$geneId), character(1)),
        transcript_id = vapply(all_recs, function(r) ifelse(r$type == "gene", "NA", as.character(r$featureId)), character(1)),
        feature_type = vapply(all_recs, function(r) as.character(r$type), character(1)),
        chr = vapply(all_recs, function(r) as.character(r$seqId), character(1)),
        start = vapply(all_recs, function(r) as.integer(r$start), integer(1)),
        end = vapply(all_recs, function(r) as.integer(r$end), integer(1)),
        strand = vapply(all_recs, function(r) as.character(r$strand), character(1)),
        length = vapply(all_recs, function(r) as.integer(r$length), integer(1)),
        status = vapply(all_recs, function(r) as.character(r$status), character(1)),
        clipped = rep(FALSE, length(all_recs)),
        clip_details = rep("", length(all_recs)),
        message = vapply(all_recs, function(r) if (is.null(r$warning)) "" else as.character(r$warning), character(1)),
        stringsAsFactors = FALSE
      )
    } else NULL

    rows_ext <- if (length(ext_qc_recs) > 0L) {
      data.frame(
        gene_id = vapply(ext_qc_recs, function(r) as.character(r$geneId), character(1)),
        transcript_id = vapply(ext_qc_recs, function(r) as.character(r$transcriptId), character(1)),
        feature_type = vapply(ext_qc_recs, function(r) as.character(r$featureType), character(1)),
        chr = vapply(ext_qc_recs, function(r) as.character(r$seqId), character(1)),
        start = vapply(ext_qc_recs, function(r) as.integer(r$start), integer(1)),
        end = vapply(ext_qc_recs, function(r) as.integer(r$end), integer(1)),
        strand = vapply(ext_qc_recs, function(r) as.character(r$strand), character(1)),
        length = vapply(ext_qc_recs, function(r) as.integer(r$length), integer(1)),
        status = vapply(ext_qc_recs, function(r) as.character(r$status), character(1)),
        clipped = vapply(ext_qc_recs, function(r) isTRUE(r$clipped), logical(1)),
        clip_details = vapply(ext_qc_recs, function(r) as.character(r$clipDetails), character(1)),
        message = vapply(ext_qc_recs, function(r) as.character(r$message), character(1)),
        stringsAsFactors = FALSE
      )
    } else NULL

    ext_qc_df <- rbind(rows_main, rows_ext)
    utils::write.csv(ext_qc_df, file = ext_qc_csv, row.names = FALSE)
  } else {
    writeLines("gene_id,transcript_id,feature_type,chr,start,end,strand,length,status,clipped,clip_details,message", ext_qc_csv)
  }

  all_warnings <- unique(c(
    if (!is.null(gene_res)) gene_res$warnings else character(0),
    if (!is.null(tx_res)) tx_res$warnings else character(0),
    if (!is.null(cds_res)) cds_res$warnings else character(0),
    if (!is.null(prot_res)) prot_res$warnings else character(0),
    if (!is.null(flank_res)) flank_res$warnings else character(0),
    if (!is.null(subfeat_res)) subfeat_res$warnings else character(0),
    if (length(missing_genes) > 0L) sprintf("Requested gene ID not found in annotation: %s", missing_genes) else character(0)
  ))

  warn_csv <- file.path(dir_qc, "warnings.csv")
  if (length(all_warnings) > 0L) {
    warn_df <- data.frame(
      level = rep("WARNING", length(all_warnings)),
      category = vapply(all_warnings, function(w) {
        if (grepl("clipped", w, ignore.case = TRUE)) "CLIPPING"
        else if (grepl("not found", w, ignore.case = TRUE)) "MISSING_GENE"
        else if (grepl("invalid|out-of-bounds", w, ignore.case = TRUE)) "COORDINATE"
        else "EXTRACTION"
      }, character(1)),
      message = as.character(all_warnings),
      stringsAsFactors = FALSE
    )
    utils::write.csv(warn_df, file = warn_csv, row.names = FALSE)
  } else {
    writeLines("level,category,message", warn_csv)
  }

  success_cnt <- sum(vapply(all_recs, function(r) r$status %in% c("success", "warning"), logical(1)))
  fail_cnt <- sum(vapply(all_recs, function(r) r$status == "failed", logical(1)))
  genes_ok <- if (!is.null(gene_res)) length(gene_res$sequences) else 0L
  features_extracted <- nrow(feat_coord_df) + genes_ok
  final_status <- if (fail_cnt > 0L && genes_ok == 0L) "FAILED" else if (length(all_warnings) > 0L || fail_cnt > 0L) "SUCCESS_WITH_WARNINGS" else "SUCCESS"

  qc_summary_path <- file.path(dir_qc, "qc_summary.txt")
  qc_lines <- c(
    "GeneSeqR / GenomeXtract - QC Summary",
    "====================================",
    sprintf("Total annotation records read: %d", if (!is.null(annotation_qc)) annotation_qc$totalRecords else 0L),
    sprintf("Genes identified:              %d", if (!is.null(annotation_qc)) annotation_qc$genesIdentified else 0L),
    sprintf("Transcripts identified:        %d", if (!is.null(annotation_qc)) annotation_qc$transcriptsIdentified else 0L),
    sprintf("Genes requested:               %d", as.integer(requested_genes_count)),
    sprintf("Genes successfully processed:  %d", genes_ok),
    sprintf("Genes not found:               %d", length(missing_genes)),
    sprintf("Features extracted:            %d", features_extracted),
    sprintf("Warnings:                      %d", length(all_warnings)),
    sprintf("Errors:                        %d", fail_cnt),
    sprintf("Final status:                  %s", final_status),
    "",
    "Output File Locations:",
    paste("  Output Directory:     ", output_dir),
    paste("  Gene Sequences:       ", dir_gene_seq),
    paste("  Feature Sequences:    ", dir_feat_seq),
    paste("  Gene Coordinates:     ", gene_coord_csv),
    paste("  Feature Coordinates:  ", feat_coord_csv),
    paste("  QC Reports:           ", dir_qc)
  )
  writeLines(qc_lines, qc_summary_path)

  # Backward-compatible extraction_report.txt
  report_path <- file.path(output_dir, "extraction_report.txt")
  rep_lines <- c(
    "GenomeXtract Desktop - Sequence Extraction Report",
    paste("Generated:", format(Sys.time(), "%Y-%m-%d %H:%M:%S %Z")),
    paste("Project:", project_name),
    paste("Assembly:", assembly_version),
    paste("Output Directory:", output_dir),
    paste("Genes Extracted:", genes_ok),
    paste("Transcripts Extracted:", if (!is.null(tx_res)) length(tx_res$sequences) else 0L),
    paste("CDS Extracted:", if (!is.null(cds_res)) length(cds_res$sequences) else 0L),
    paste("Proteins Translated:", if (!is.null(prot_res)) length(prot_res$sequences) else 0L),
    paste("Features Extracted (total):", features_extracted),
    paste("Successful Operations:", success_cnt),
    paste("Failed Operations:", fail_cnt),
    paste("Duration (ms):", duration_ms),
    "",
    if (length(all_warnings) > 0L) c("Warnings:", paste(" -", all_warnings)) else "Warnings: None"
  )
  writeLines(rep_lines, report_path)

  # README.txt & run_metadata.txt
  writeLines(c(
    "GeneSeqR / GenomeXtract Output Directory",
    "========================================",
    "01_Gene_Sequences/     - gene_body.fasta, gene_with_upstream_2kb.fasta, gene_with_flanks.fasta",
    "02_Feature_Sequences/  - promoters.fasta, exons.fasta, introns.fasta, CDS.fasta, five_prime_UTR.fasta, three_prime_UTR.fasta",
    "03_Gene_Coordinates/   - gene_coordinates.csv, gene_coordinates.xlsx",
    "04_Feature_Coordinates/- feature_coordinates.csv, feature_coordinates.xlsx",
    "05_QC/                 - annotation_QC.csv, extraction_QC.csv, warnings.csv, qc_summary.txt",
    "run_metadata.txt       - Execution parameters and environment metadata"
  ), file.path(output_dir, "README.txt"))

  writeLines(c(
    sprintf("timestamp=%s", format(Sys.time(), "%Y-%m-%dT%H:%M:%SZ", tz = "UTC")),
    sprintf("project_name=%s", project_name),
    sprintf("assembly_version=%s", assembly_version),
    sprintf("r_version=%s", R.version.string),
    sprintf("upstream_bp=%s", ifelse(is.null(run_params$upstreamBp), 2000L, run_params$upstreamBp)),
    sprintf("downstream_bp=%s", ifelse(is.null(run_params$downstreamBp), 2000L, run_params$downstreamBp)),
    sprintf("promoter_bp=%s", ifelse(is.null(run_params$promoterBp), 2000L, run_params$promoterBp)),
    sprintf("make_zip=%s", isTRUE(make_zip)),
    sprintf("duration_ms=%d", as.integer(duration_ms))
  ), file.path(output_dir, "run_metadata.txt"))

  zip_archive_path <- NULL
  if (isTRUE(make_zip) && exists("gx_create_zip_archive")) {
    candidate_zip <- file.path(dirname(output_dir), paste0(basename(output_dir), ".zip"))
    if (gx_create_zip_archive(output_dir, candidate_zip)) {
      zip_archive_path <- candidate_zip
    }
  }

  norm_or_null <- function(p) if (is.null(p) || !file.exists(p)) NULL else normalizePath(p, winslash = "\\", mustWork = FALSE)

  list(
    outputDir = normalizePath(output_dir, winslash = "\\", mustWork = FALSE),
    geneFastaPath = norm_or_null(gene_fa),
    transcriptFastaPath = norm_or_null(tx_fa),
    cdsFastaPath = norm_or_null(cds_fa),
    proteinFastaPath = norm_or_null(prot_fa),
    annotationCsvPath = norm_or_null(csv_path),
    reportPath = norm_or_null(report_path),
    geneCoordinatesCsvPath = norm_or_null(gene_coord_csv),
    geneCoordinatesXlsxPath = norm_or_null(gene_coord_xlsx),
    featureCoordinatesCsvPath = norm_or_null(feat_coord_csv),
    featureCoordinatesXlsxPath = norm_or_null(feat_coord_xlsx),
    qcSummaryPath = norm_or_null(qc_summary_path),
    zipArchivePath = norm_or_null(zip_archive_path),
    successCount = success_cnt,
    failureCount = fail_cnt,
    warnings = as.list(all_warnings)
  )
}
