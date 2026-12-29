export type NavPage =
  | 'dashboard'
  | 'projects'
  | 'rstudio'
  | 'fasta-manager'
  | 'chromosome-splitter'
  | 'genome-indexing'
  | 'genome-explorer'
  | 'gff3-explorer'
  | 'gene-explorer'
  | 'gene-structure'
  | 'sequence-extraction'
  | 'results-manager'
  | 'processing-jobs'
  | 'runtime-manager'
  | 'cloud-backup'
  | 'settings'
  | 'documentation';

export type ProjectStatus = 'active' | 'archived';

export interface GenomeProject {
  id: string;
  name: string;
  organism: string;
  species: string;
  assemblyVersion: string;
  description: string;
  projectDir: string;
  referenceFastaPath: string | null;
  referenceFastaSize: number | null;
  referenceFastaCompressed: boolean;
  faiIndexPath: string | null;
  faiValid: boolean;
  gff3Path: string | null;
  gff3Size: number | null;
  status: ProjectStatus;
  cloudBackupStatus: 'none' | 'synced' | 'partial' | 'pending' | 'error';
  lastBackupAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  organism: string;
  species: string;
  assemblyVersion: string;
  description?: string;
  baseDirectory?: string;
}

export interface ChromosomeRecord {
  id: number;
  projectId: string;
  seqId: string;
  header: string;
  recordIndex: number;
  length: number;
  gcContent: number | null;
  nCount: number;
  selected: boolean;
  validationStatus: 'valid' | 'duplicate' | 'empty' | 'invalid_chars' | 'warning';
  validationMessage: string | null;
  splitFilePath: string | null;
  splitFileSize: number | null;
  splitVerified: boolean;
}

export interface FastaValidationReport {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  isCompressed: boolean;
  recordCount: number;
  totalLength: number;
  overallGcContent: number | null;
  duplicateIds: string[];
  invalidRecords: Array<{ seqId: string; recordIndex: number; reason: string }>;
  emptyRecords: Array<{ seqId: string; recordIndex: number }>;
  validationStatus: 'valid' | 'warnings' | 'invalid';
  records: Array<{
    seqId: string;
    header: string;
    recordIndex: number;
    length: number;
    gcContent: number | null;
    nCount: number;
    validationStatus: 'valid' | 'duplicate' | 'empty' | 'invalid_chars' | 'warning';
    validationMessage: string | null;
  }>;
  durationMs: number;
}

export interface SplitResult {
  outputDir: string;
  reportsDir: string;
  summaryCsvPath: string;
  reportTxtPath: string;
  splitFiles: Array<{
    seqId: string;
    filePath: string;
    sizeBytes: number;
    length: number;
    verified: boolean;
  }>;
  totalSplit: number;
  failedCount: number;
  durationMs: number;
}

export interface IndexResult {
  fastaPath: string;
  indexedFastaPath: string;
  faiPath: string;
  valid: boolean;
  recordCount: number;
  totalLength: number;
  decompressedForIndex: boolean;
  durationMs: number;
}

export interface Gff3ValidationReport {
  gff3Path: string;
  fileName: string;
  fileSizeBytes: number;
  totalFeatures: number;
  featureCounts: Record<string, number>;
  geneCount: number;
  transcriptCount: number;
  exonCount: number;
  cdsCount: number;
  utrCount: number;
  matchingSeqIds: string[];
  missingInFastaSeqIds: string[];
  fastaOnlySeqIds: string[];
  invalidCoordinatesCount: number;
  outOfBoundsCount: number;
  missingParentCount: number;
  parsingErrors: string[];
  validationStatus: 'compatible' | 'warnings' | 'incompatible';
  durationMs: number;
}

export interface GeneFeatureSummary {
  id: number;
  projectId: string;
  geneId: string;
  geneName: string;
  seqId: string;
  source: string;
  start: number;
  end: number;
  strand: '+' | '-' | '.';
  length: number;
  biotype: string | null;
  transcriptCount: number;
  exonCount: number;
  cdsCount: number;
  attributesJson: string;
}

export interface TranscriptFeature {
  transcriptId: string;
  transcriptName: string;
  parentGeneId: string;
  seqId: string;
  start: number;
  end: number;
  strand: '+' | '-' | '.';
  exons: Array<{ id: string; start: number; end: number; rank: number }>;
  cds: Array<{ id: string; start: number; end: number; phase: number; rank: number }>;
  utrs: Array<{ id: string; type: 'five_prime_UTR' | 'three_prime_UTR' | 'UTR'; start: number; end: number }>;
}

export interface GeneHierarchyDetail {
  gene: GeneFeatureSummary;
  transcripts: TranscriptFeature[];
}

export type ExtractionTargetType =
  | 'gene'
  | 'transcript'
  | 'cds'
  | 'protein'
  | 'flanks'
  | 'promoter'
  | 'exon'
  | 'intron'
  | 'utr';

export type ExtractionSelectionMode = 'genes' | 'transcripts' | 'chromosome' | 'region';

export interface ExtractionChromosomeGenes {
  seqId: string;
  geneCount: number;
  genes: Array<{
    geneId: string;
    geneName: string;
  }>;
}

export interface ExtractionRequest {
  projectId: string;
  selectionMode: ExtractionSelectionMode;
  geneIds?: string[];
  transcriptIds?: string[];
  chromosome?: string;
  regionStart?: number;
  regionEnd?: number;
  extractTypes: ExtractionTargetType[];
  outputDir?: string;
  label?: string;
  geneticCode?: number;
  requireCompleteCds?: boolean;
  includeHeaderMetadata?: boolean;
  upstreamBp?: number;
  downstreamBp?: number;
  promoterBp?: number;
  makeZip?: boolean;
}

export interface ExtractionHistoryItem {
  id: string;
  jobId: string;
  projectId: string;
  projectName: string;
  assemblyVersion: string;
  label: string | null;
  sortOrder: number;
  selectionMode: ExtractionSelectionMode;
  extractTypes: ExtractionTargetType[];
  genesByChromosome: ExtractionChromosomeGenes[];
  selectedGenesCount: number;
  extractedTranscriptsCount: number;
  cdsCount: number;
  successCount: number;
  failureCount: number;
  outputDir: string;
  geneFastaPath: string | null;
  transcriptFastaPath: string | null;
  cdsFastaPath: string | null;
  proteinFastaPath: string | null;
  annotationCsvPath: string | null;
  reportPath: string | null;
  zipArchivePath: string | null;
  durationMs: number;
  createdAt: string;
  warnings: string[];
}

export type JobType =
  | 'fasta_validation'
  | 'chromosome_detection'
  | 'fasta_splitting'
  | 'fasta_indexing'
  | 'gff3_parsing'
  | 'annotation_validation'
  | 'gene_extraction'
  | 'transcript_extraction'
  | 'cds_extraction'
  | 'protein_translation'
  | 'batch_extraction'
  | 'cloud_backup'
  | 'runtime_install';

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface ProcessingJob {
  id: string;
  projectId: string | null;
  projectName: string | null;
  jobType: JobType;
  status: JobStatus;
  progress: number;
  progressMessage: string | null;
  startTime: string;
  endTime: string | null;
  logPath: string | null;
  outputPath: string | null;
  errorDetails: string | null;
  resultJson: string | null;
}

export type RuntimeMode = 'existing' | 'managed';

export interface RPackageStatus {
  name: string;
  source: 'CRAN' | 'Bioconductor';
  required: boolean;
  installed: boolean;
  version: string | null;
  minVersion: string;
  compatible: boolean;
  location: string | null;
}

export interface RRuntimeInfo {
  mode: RuntimeMode;
  detected: boolean;
  rExecutablePath: string | null;
  rVersion: string | null;
  biocVersion: string | null;
  libraryPaths: string[];
  managedLibraryPath: string;
  managedRuntimePath: string;
  existingRPaths: string[];
  packages: RPackageStatus[];
  installedCount: number;
  missingCount: number;
  status: 'ready' | 'missing_packages' | 'not_found' | 'incompatible';
  checkedAt: string;
}

export type CloudProviderType = 'disabled' | 'local_vault' | 's3_compatible' | 'webdav';

export interface CloudConfig {
  enabled: boolean;
  provider: CloudProviderType;
  endpoint: string;
  bucketOrPath: string;
  region: string;
  accessKey: string;
  hasSecret: boolean;
  autoSyncMetadataOnly: boolean;
}

export interface CloudBackupSelection {
  projectId: string;
  includeMetadata: boolean;
  includeAnnotations: boolean;
  includeChromosomeFastas: boolean;
  includeExtractionResults: boolean;
  includeReports: boolean;
  includeRawFastaOptIn: boolean;
}

export interface CloudBackupRecord {
  id: string;
  projectId: string;
  projectName: string;
  provider: CloudProviderType;
  includedScopes: string[];
  fileCount: number;
  totalBytes: number;
  status: 'completed' | 'partial' | 'failed' | 'in_progress';
  remoteLocation: string;
  conflictDetected: boolean;
  errorMessage: string | null;
  createdAt: string;
}

export interface AppSettings {
  defaultProjectsDir: string;
  defaultOutputsDir: string;
  rRuntimeMode: RuntimeMode;
  customRExecutable: string | null;
  managedRLibraryDir: string;
  maxConcurrentJobs: number;
  streamChunkLines: number;
  cleanupTempOnExit: boolean;
  cloudEnabled: boolean;
  /** UI colour scheme: 'light' | 'dark' | 'system' */
  colorTheme: 'light' | 'dark' | 'system';
  /** Optional user-configured path to rstudio.exe */
  rstudioExecutablePath: string | null;
}

export interface RStudioInfo {
  detected: boolean;
  executablePath: string | null;
  discoveredPaths: string[];
  version: string | null;
}

export interface RStudioWorkspaceStatus {
  projectId: string;
  rprojPath: string;
  rprojExists: boolean;
  starterScriptPath: string;
  starterScriptExists: boolean;
  renvironPath: string;
  renvironExists: boolean;
  scripts: Array<{ name: string; path: string; updatedAt: string }>;
}

/** A saved snapshot of the Gene Structure Viewer for a single gene. */
export interface SavedGeneStructure {
  id: string;
  projectId: string;
  geneId: string;
  geneName: string;
  chromosome: string;
  strand: string;
  geneStart: number;
  geneEnd: number;
  transcriptCount: number;
  /** Full GeneHierarchyDetail serialised as JSON for re-rendering the SVG. */
  detailJson: GeneHierarchyDetail;
  /** User-supplied label (defaults to geneId). */
  label: string;
  /** Raw SVG markup captured at save time. */
  svgSnapshot: string;
  savedAt: string;
  note: string;
}

export interface DashboardStats {
  totalProjects: number;
  totalFastaFiles: number;
  totalChromosomes: number;
  totalAnnotatedGenes: number;
  totalTranscripts: number;
  totalExtractedSequences: number;
  totalCompletedJobs: number;
  totalStorageBytes: number;
}

export interface AppNotification {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
}

