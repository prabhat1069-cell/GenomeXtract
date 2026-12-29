# GenomeXtract Desktop — IPC & R Engine API Documentation

## Security Architecture
- `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`
- All renderer calls pass through `electron/preload.ts` (`window.genomeXtract`).
- Inputs and file paths are validated with `zod` and `electron/services/security.ts`.
- R commands run via `Rscript.exe --vanilla R/cli_runner.R <request.json> <response.json> <r_dir> [managed_lib_dir]`.

## IPC Channels
- **Projects**: `projects:list`, `projects:create`, `projects:update`, `projects:delete`, `projects:exportZip`
- **FASTA / Chromosomes / Indexing**: `fasta:import`, `fasta:listChromosomes`, `fasta:setChromosomeSelection`, `fasta:splitChromosomes`, `fasta:exportSplitZip`, `fasta:indexGenome`, `fasta:validateIndex`
- **GFF3 & Exploration**: `gff3:import`, `gff3:validate`, `gff3:queryGenes`, `gff3:geneHierarchy`, `gff3:exploreChromosome`, `gff3:exportGenesCsv`
- **Extraction & Results**: `extraction:run`, `extraction:history`, `extraction:update`, `extraction:reorder`, `extraction:delete`, `extraction:exportZip`
- **Jobs**: `jobs:list`, `jobs:cancel`, `jobs:readLog`, event `jobs:updated`
- **Runtime**: `runtime:inspect`, `runtime:switchMode`, `runtime:installDependencies`
- **Cloud**: `cloud:getConfig`, `cloud:saveConfig`, `cloud:clearCredentials`, `cloud:testConnection`, `cloud:runBackup`, `cloud:listBackups`, `cloud:restore`, `cloud:deleteBackup`

