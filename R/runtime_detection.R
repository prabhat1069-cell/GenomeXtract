# runtime_detection.R - Detect R version, executable path, library paths, and runtime mode

gx_detect_runtime <- function(managed_lib_dir = NULL, mode = "existing") {
  r_home <- R.home()
  r_bin  <- file.path(r_home, "bin")
  rscript_exe <- if (.Platform$OS.type == "windows") {
    cand64   <- file.path(r_bin, "x64", "Rscript.exe")
    cand_root <- file.path(r_bin, "Rscript.exe")
    if (file.exists(cand64)) cand64 else cand_root
  } else {
    file.path(r_bin, "Rscript")
  }

  if (!is.null(managed_lib_dir) && nzchar(managed_lib_dir)) {
    dir.create(managed_lib_dir, recursive = TRUE, showWarnings = FALSE)
    if (identical(mode, "managed")) {
      .libPaths(unique(c(normalizePath(managed_lib_dir, winslash = "/", mustWork = FALSE), .libPaths())))
    }
  }

  r_ver <- paste0(R.version$major, ".", R.version$minor)

  # --- FIX: BiocManager::version() contacts bioconductor.org to validate the
  #          Bioc/R version matrix. This hangs or errors without internet access.
  #          Use a local-only approach: read the installed version from DESCRIPTION
  #          and never call the validation endpoint.
  bioc_ver <- tryCatch({
    if (requireNamespace("BiocManager", quietly = TRUE)) {
      desc_path <- system.file("DESCRIPTION", package = "BiocManager")
      if (nzchar(desc_path) && file.exists(desc_path)) {
        # Parse Version: field without loading the full package environment
        lines <- readLines(desc_path, warn = FALSE)
        ver_line <- grep("^Version:", lines, value = TRUE)[1]
        if (!is.na(ver_line)) sub("^Version:\\s*", "", ver_line) else NULL
      } else {
        NULL
      }
    } else {
      NULL
    }
  }, error = function(e) NULL)

  list(
    detected        = TRUE,
    mode            = mode,
    rExecutablePath = normalizePath(rscript_exe, winslash = "\\", mustWork = FALSE),
    rHome           = normalizePath(r_home,      winslash = "\\", mustWork = FALSE),
    rVersion        = r_ver,
    biocVersion     = bioc_ver,
    libraryPaths    = .libPaths(),
    platform        = R.version$platform
  )
}
