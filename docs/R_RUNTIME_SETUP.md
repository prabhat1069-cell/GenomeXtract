# R & Bioconductor Runtime Setup Guide (Windows 10 / 11 x64)

## Mode A: Existing R Installation
GenomeXtract scans `C:\Program Files\R\R-*\bin\x64\Rscript.exe`, `%LOCALAPPDATA%\Programs\R`, and `PATH`.
If `jsonlite`, `BiocManager`, `Biostrings`, `GenomicRanges`, `Rsamtools`, `rtracklayer`, and `GenomicFeatures` are already installed, GenomeXtract uses your existing R environment immediately without modifying it.

## Mode B: Isolated Managed Library
If Bioconductor packages are missing or you lack administrator permissions to write to `C:\Program Files\R`, open **Runtime Manager** inside GenomeXtract and click **Install / Repair in Managed Library**.
This provisions packages strictly inside `%LOCALAPPDATA%\GenomeXtract\R-Library` without modifying your system R library.

## Offline Lab Installation
Provide a local MiniCRAN/Bioconductor mirror directory in the Runtime Manager's **Local Repository Path** field before clicking Install/Repair.

## Manual R Console Installation
```r
install.packages(c("jsonlite", "BiocManager"))
BiocManager::install(c(
  "Biostrings", "GenomicRanges", "Rsamtools",
  "rtracklayer", "GenomicFeatures", "BiocParallel"
))
```

