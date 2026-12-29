# logging.R - Structured logging and progress reporting for GenomeXtract R engine

gx_log_file <- NULL

gx_init_logger <- function(log_path = NULL) {
  if (!is.null(log_path) && nzchar(log_path)) {
    dir.create(dirname(log_path), recursive = TRUE, showWarnings = FALSE)
    gx_log_file <<- log_path
  }
}

gx_log <- function(level = "INFO", message = "") {
  ts <- format(Sys.time(), "%Y-%m-%dT%H:%M:%OS3Z", tz = "UTC")
  line <- sprintf("[%s] [%s] %s", ts, toupper(level), message)
  if (!is.null(gx_log_file)) {
    tryCatch({
      cat(line, "\n", file = gx_log_file, append = TRUE, sep = "")
    }, error = function(e) NULL)
  }
  message(line)
}

gx_progress <- function(percent, msg) {
  pct <- max(0, min(100, round(as.numeric(percent), 1)))
  payload <- jsonlite::toJSON(
    list(percent = pct, message = as.character(msg)),
    auto_unbox = TRUE
  )
  cat(paste0("GX_PROGRESS:", payload, "\n"))
  flush.console()
}

