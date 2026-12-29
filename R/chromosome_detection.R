# chromosome_detection.R - Automatic chromosome and scaffold identifier detection

gx_detect_chromosomes <- function(file_path, chunk_lines = 50000L) {
  # Reuses streaming validation to preserve exact FASTA identifiers without assumptions
  res <- gx_validate_fasta(file_path, chunk_lines = chunk_lines)
  list(
    filePath = res$filePath,
    recordCount = res$recordCount,
    totalLength = res$totalLength,
    validationStatus = res$validationStatus,
    chromosomes = res$records
  )
}

