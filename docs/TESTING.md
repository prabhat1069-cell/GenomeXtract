# Testing & Quality Assurance Documentation

## Automated Test Suites
1. **Vitest TypeScript & R Engine Integration Suite** (`npm test`)
   - `tests/unit/database.test.ts`: Verifies SQLite schema initialization, empty startup state (Strict Data Authenticity Policy), project creation, chromosome/gene storage and querying, and `LocalVaultAdapter` upload/list/restore/delete.
   - `tests/unit/rEngine.test.ts`: Exercises real `Rscript.exe` execution against `R/cli_runner.R` for FASTA validation (uncompressed + gzipped), chromosome naming conventions (`chr1`, `Chr02`, `scaffold_10`, `NC_000003.1`), duplicate ID & invalid IUPAC base detection, empty record detection, and selective chromosome splitting with output verification.

2. **R Engine Standalone Verification** (`Rscript tests/r/test_r_engine.R`)
   - Validates runtime detection, streaming FASTA checks, chromosome splitting, and (when Bioconductor packages are installed) `.fai` indexing, GFF3 parsing, positive/negative strand extraction, CDS phase handling, incomplete CDS warnings, and protein translation.

## Isolated Synthetic Fixtures
`tests/fixtures/sample_genome.fasta` and `tests/fixtures/sample_annotations.gff3` are strictly isolated for automated/manual testing and are excluded from production builds (`electron-builder.yml`). They are never preloaded by the application.

