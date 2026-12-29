# dependency_check.R - Check CRAN & Bioconductor packages and compatibility

gx_required_packages <- function() {
  list(
    list(name = "jsonlite",        source = "CRAN",         required = TRUE,  minVersion = "1.8.0"),
    list(name = "BiocManager",     source = "CRAN",         required = TRUE,  minVersion = "1.30.0"),
    list(name = "Biostrings",      source = "Bioconductor", required = TRUE,  minVersion = "2.66.0"),
    list(name = "GenomicRanges",   source = "Bioconductor", required = TRUE,  minVersion = "1.50.0"),
    list(name = "Rsamtools",       source = "Bioconductor", required = TRUE,  minVersion = "2.14.0"),
    list(name = "rtracklayer",     source = "Bioconductor", required = TRUE,  minVersion = "1.58.0"),
    list(name = "GenomicFeatures", source = "Bioconductor", required = TRUE,  minVersion = "1.50.0"),
    list(name = "BiocParallel",    source = "Bioconductor", required = FALSE, minVersion = "1.32.0")
  )
}

gx_check_dependencies <- function(managed_lib_dir = NULL, mode = "existing") {
  runtime <- gx_detect_runtime(managed_lib_dir = managed_lib_dir, mode = mode)
  specs   <- gx_required_packages()
  ip      <- installed.packages()
  ip_names <- rownames(ip)

  pkg_results <- lapply(specs, function(spec) {
    is_inst <- spec$name %in% ip_names
    ver  <- if (is_inst) as.character(ip[spec$name, "Version"]) else NULL
    loc  <- if (is_inst) as.character(ip[spec$name, "LibPath"]) else NULL
    compat <- if (is_inst && !is.null(ver)) {
      tryCatch(utils::compareVersion(ver, spec$minVersion) >= 0, error = function(e) TRUE)
    } else {
      FALSE
    }
    list(
      name       = spec$name,
      source     = spec$source,
      required   = spec$required,
      installed  = is_inst,
      version    = ver,
      minVersion = spec$minVersion,
      compatible = compat,
      location   = loc
    )
  })

  installed_count <- sum(vapply(pkg_results, function(p) isTRUE(p$installed), logical(1)))
  missing_req     <- sum(vapply(pkg_results, function(p) isTRUE(p$required) && !isTRUE(p$installed), logical(1)))
  incompat_req    <- sum(vapply(pkg_results, function(p) isTRUE(p$required) && isTRUE(p$installed) && !isTRUE(p$compatible), logical(1)))

  status <- if (missing_req > 0) {
    "missing_packages"
  } else if (incompat_req > 0) {
    "incompatible"
  } else {
    "ready"
  }

  list(
    runtime        = runtime,
    packages       = pkg_results,
    installedCount = installed_count,
    missingCount   = sum(vapply(pkg_results, function(p) !isTRUE(p$installed), logical(1))),
    status         = status
  )
}

gx_install_dependencies <- function(target_lib_dir, packages = NULL, local_repo = NULL) {
  if (is.null(target_lib_dir) || !nzchar(target_lib_dir)) {
    stop("Target library directory must be explicitly specified so system R is not modified silently.")
  }
  dir.create(target_lib_dir, recursive = TRUE, showWarnings = FALSE)
  norm_lib <- normalizePath(target_lib_dir, winslash = "/", mustWork = TRUE)
  .libPaths(unique(c(norm_lib, .libPaths())))

  gx_progress(5, paste("Preparing library directory:", norm_lib))

  # --- FIX: prefer local_repo if given, otherwise use HTTPS CRAN mirror.
  #          Never call BiocManager::valid() or similar network-check functions
  #          during install — they fail without internet and abort the whole job.
  cran_mirror <- if (!is.null(local_repo) && nzchar(local_repo)) {
    paste0("file:///", local_repo)
  } else {
    "https://cloud.r-project.org"
  }
  options(repos = c(CRAN = cran_mirror))

  # Increase timeout to 300 s per package download on slow connections
  options(timeout = 300)

  if (!requireNamespace("jsonlite", quietly = TRUE)) {
    gx_progress(10, "Installing jsonlite...")
    install.packages("jsonlite", lib = norm_lib, quiet = FALSE)
  }

  if (!requireNamespace("BiocManager", quietly = TRUE)) {
    gx_progress(18, "Installing BiocManager...")
    install.packages("BiocManager", lib = norm_lib, quiet = FALSE)
  }

  # Reload BiocManager now that it may have just been installed
  if (!requireNamespace("BiocManager", quietly = TRUE)) {
    stop("BiocManager could not be installed. Check your internet connection and CRAN mirror.")
  }

  target_pkgs <- if (!is.null(packages) && length(packages) > 0) {
    as.character(packages)
  } else {
    c("Biostrings", "GenomicRanges", "Rsamtools", "rtracklayer", "GenomicFeatures", "BiocParallel")
  }

  n <- length(target_pkgs)
  for (i in seq_along(target_pkgs)) {
    pkg <- target_pkgs[[i]]
    pct <- 20L + as.integer(floor((i - 1) / max(1L, n) * 75))
    gx_progress(pct, paste("Installing Bioconductor package:", pkg))

    # --- FIX: suppress network validation; set ask=FALSE, update=FALSE, site_repository=NULL.
    #          Wrap in tryCatch so a single package failure doesn't abort the whole batch.
    tryCatch(
      BiocManager::install(
        pkg,
        lib         = norm_lib,
        update      = FALSE,
        ask         = FALSE,
        checkBuilt  = FALSE,
        # Avoid BiocManager hitting bioconductor.org just to validate the version
        site_repository = character(0)
      ),
      error = function(e) {
        gx_progress(pct, paste("WARNING: failed to install", pkg, "-", conditionMessage(e)))
      }
    )
  }

  gx_progress(98, "Verifying installed dependencies...")
  res <- gx_check_dependencies(managed_lib_dir = norm_lib, mode = "managed")
  gx_progress(100, "Dependency installation complete.")
  res
}
