import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  ChromosomeRecord,
  CloudBackupRecord,
  CloudBackupSelection,
  CloudConfig,
  CreateProjectInput,
  DashboardStats,
  ExtractionHistoryItem,
  ExtractionRequest,
  FastaValidationReport,
  GeneFeatureSummary,
  GeneHierarchyDetail,
  GenomeProject,
  Gff3ValidationReport,
  IndexResult,
  ProcessingJob,
  RRuntimeInfo,
  RStudioInfo,
  RStudioWorkspaceStatus,
  SavedGeneStructure,
  SplitResult,
} from '../shared/types';

export type GenomeXtractAPI = typeof api;

const api = {
  // System & Window
  getAppInfo: (): Promise<{
    name: string;
    version: string;
    platform: string;
    arch: string;
    userDataPath: string;
  }> => ipcRenderer.invoke('system:appInfo'),
  selectFastaFile: (): Promise<string | null> => ipcRenderer.invoke('dialog:selectFasta'),
  selectGff3File: (): Promise<string | null> => ipcRenderer.invoke('dialog:selectGff3'),
  selectDirectory: (title?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:selectDirectory', title),
  selectExecutable: (): Promise<string | null> => ipcRenderer.invoke('dialog:selectExecutable'),
  saveFileDialog: (
    defaultName: string,
    filters: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null> => ipcRenderer.invoke('dialog:saveFile', defaultName, filters),
  openPathInExplorer: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('system:showInFolder', targetPath),
  readFilePreview: (
    filePath: string,
    maxBytes?: number
  ): Promise<{ content: string; truncated: boolean; totalBytes: number }> =>
    ipcRenderer.invoke('system:readFilePreview', filePath, maxBytes),
  copyFileTo: (sourcePath: string, destPath: string): Promise<string> =>
    ipcRenderer.invoke('system:copyFileTo', sourcePath, destPath),
  cleanupTemp: (): Promise<{ removedCount: number }> => ipcRenderer.invoke('system:cleanupTemp'),

  // Settings
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:save', patch),

  // Dashboard
  getDashboardStats: (): Promise<DashboardStats> => ipcRenderer.invoke('dashboard:stats'),

  // Projects
  listProjects: (): Promise<GenomeProject[]> => ipcRenderer.invoke('projects:list'),
  createProject: (input: CreateProjectInput): Promise<GenomeProject> =>
    ipcRenderer.invoke('projects:create', input),
  updateProject: (id: string, patch: Record<string, unknown>): Promise<GenomeProject | null> =>
    ipcRenderer.invoke('projects:update', id, patch),
  deleteProject: (id: string): Promise<boolean> => ipcRenderer.invoke('projects:delete', id),
  exportProjectZip: (
    projectId: string,
    destinationZipPath: string
  ): Promise<{ zipPath: string; sizeBytes: number; fileCount: number }> =>
    ipcRenderer.invoke('projects:exportZip', projectId, destinationZipPath),

  // FASTA & Chromosomes
  importFasta: (
    projectId: string,
    fastaPath: string,
    copyIntoProject?: boolean
  ): Promise<FastaValidationReport> =>
    ipcRenderer.invoke('fasta:import', projectId, fastaPath, copyIntoProject),
  listChromosomes: (projectId: string): Promise<ChromosomeRecord[]> =>
    ipcRenderer.invoke('fasta:listChromosomes', projectId),
  setChromosomeSelection: (
    projectId: string,
    selectedSeqIds: string[]
  ): Promise<ChromosomeRecord[]> =>
    ipcRenderer.invoke('fasta:setChromosomeSelection', projectId, selectedSeqIds),
  splitChromosomes: (projectId: string, selectedSeqIds?: string[]): Promise<SplitResult> =>
    ipcRenderer.invoke('fasta:splitChromosomes', projectId, selectedSeqIds),
  exportSplitChromosomesZip: (
    projectId: string,
    destinationZipPath: string
  ): Promise<{ zipPath: string; sizeBytes: number; fileCount: number }> =>
    ipcRenderer.invoke('fasta:exportSplitZip', projectId, destinationZipPath),
  indexGenome: (projectId: string, force?: boolean): Promise<IndexResult> =>
    ipcRenderer.invoke('fasta:indexGenome', projectId, force),
  validateIndex: (
    projectId: string
  ): Promise<{ valid: boolean; reason: string | null; recordCount: number }> =>
    ipcRenderer.invoke('fasta:validateIndex', projectId),

  // GFF3 & Exploration
  importGff3: (
    projectId: string,
    gff3Path: string,
    copyIntoProject?: boolean
  ): Promise<{
    parseSummary: {
      geneCount: number;
      transcriptCount: number;
      exonCount: number;
      cdsCount: number;
    };
    validation: Gff3ValidationReport;
  }> => ipcRenderer.invoke('gff3:import', projectId, gff3Path, copyIntoProject),
  validateAnnotations: (projectId: string): Promise<Gff3ValidationReport> =>
    ipcRenderer.invoke('gff3:validate', projectId),
  queryGenes: (params: {
    projectId: string;
    search?: string;
    chromosome?: string;
    strand?: string;
    sortBy?: 'start' | 'length' | 'geneId' | 'geneName' | 'transcriptCount';
    sortDir?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): Promise<{ items: GeneFeatureSummary[]; total: number }> =>
    ipcRenderer.invoke('gff3:queryGenes', params),
  getGeneHierarchy: (projectId: string, geneId: string): Promise<GeneHierarchyDetail> =>
    ipcRenderer.invoke('gff3:geneHierarchy', projectId, geneId),
  exploreChromosome: (params: {
    projectId: string;
    seqId: string;
    chromLength: number;
    regionStart?: number;
    regionEnd?: number;
    bins?: number;
  }): Promise<unknown> => ipcRenderer.invoke('gff3:exploreChromosome', params),
  exportSelectedGenesCsv: (
    projectId: string,
    geneIds: string[],
    destinationPath: string
  ): Promise<{ exportedCount: number; filePath: string }> =>
    ipcRenderer.invoke('gff3:exportGenesCsv', projectId, geneIds, destinationPath),

  // Sequence Extraction & Results
  runExtraction: (req: ExtractionRequest): Promise<ExtractionHistoryItem> =>
    ipcRenderer.invoke('extraction:run', req),
  listExtractionHistory: (projectId?: string): Promise<ExtractionHistoryItem[]> =>
    ipcRenderer.invoke('extraction:history', projectId),
  updateExtractionResult: (
    extractionId: string,
    patch: { label?: string | null; sortOrder?: number }
  ): Promise<ExtractionHistoryItem | null> =>
    ipcRenderer.invoke('extraction:update', extractionId, patch),
  reorderExtractionResults: (orderedIds: string[]): Promise<boolean> =>
    ipcRenderer.invoke('extraction:reorder', orderedIds),
  deleteExtractionResult: (extractionId: string, deleteFiles?: boolean): Promise<boolean> =>
    ipcRenderer.invoke('extraction:delete', extractionId, deleteFiles),
  exportExtractionZip: (
    extractionId: string,
    destinationZipPath: string
  ): Promise<{ zipPath: string; sizeBytes: number; fileCount: number }> =>
    ipcRenderer.invoke('extraction:exportZip', extractionId, destinationZipPath),
  saveExtractionStructureImages: (
    extractionId: string,
    images: Array<{ fileName: string; base64Data: string }>,
    rebuildZip?: boolean
  ): Promise<{ savedPaths: string[]; zipArchivePath: string | null }> =>
    ipcRenderer.invoke('extraction:saveStructureImages', extractionId, images, rebuildZip),

  // Background Jobs
  listJobs: (projectId?: string): Promise<ProcessingJob[]> =>
    ipcRenderer.invoke('jobs:list', projectId),
  cancelJob: (jobId: string): Promise<boolean> => ipcRenderer.invoke('jobs:cancel', jobId),
  readJobLog: (jobId: string): Promise<string> => ipcRenderer.invoke('jobs:readLog', jobId),
  onJobUpdated: (callback: (job: ProcessingJob) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, job: ProcessingJob) => callback(job);
    ipcRenderer.on('jobs:updated', listener);
    return () => {
      ipcRenderer.removeListener('jobs:updated', listener);
    };
  },

  // R Runtime Management
  inspectRuntime: (): Promise<RRuntimeInfo> => ipcRenderer.invoke('runtime:inspect'),
  switchRuntimeMode: (mode: 'existing' | 'managed', customExe?: string | null): Promise<RRuntimeInfo> =>
    ipcRenderer.invoke('runtime:switchMode', mode, customExe),
  installBioconductorDependencies: (params: {
    targetLibDir?: string;
    packages?: string[];
    localRepo?: string | null;
  }): Promise<unknown> => ipcRenderer.invoke('runtime:installDependencies', params),

  // Cloud Backup
  getCloudConfig: (): Promise<CloudConfig> => ipcRenderer.invoke('cloud:getConfig'),
  saveCloudConfig: (
    cfg: Omit<CloudConfig, 'hasSecret'> & { secretKey?: string }
  ): Promise<CloudConfig> => ipcRenderer.invoke('cloud:saveConfig', cfg),
  clearCloudCredentials: (): Promise<CloudConfig> => ipcRenderer.invoke('cloud:clearCredentials'),
  testCloudConnection: (): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('cloud:testConnection'),
  runCloudBackup: (selection: CloudBackupSelection): Promise<CloudBackupRecord> =>
    ipcRenderer.invoke('cloud:runBackup', selection),
  listCloudBackups: (projectId?: string): Promise<CloudBackupRecord[]> =>
    ipcRenderer.invoke('cloud:listBackups', projectId),
  restoreCloudBackup: (
    projectId: string,
    destinationDir: string
  ): Promise<{ restoredCount: number }> =>
    ipcRenderer.invoke('cloud:restore', projectId, destinationDir),
  deleteCloudBackup: (projectId: string): Promise<number> =>
    ipcRenderer.invoke('cloud:deleteBackup', projectId),

  // Saved Gene Structures
  listSavedStructures: (projectId?: string): Promise<SavedGeneStructure[]> =>
    ipcRenderer.invoke('structure:list', projectId),
  saveGeneStructure: (item: SavedGeneStructure): Promise<SavedGeneStructure> =>
    ipcRenderer.invoke('structure:save', item),
  updateSavedStructure: (
    id: string,
    patch: { label?: string; note?: string }
  ): Promise<SavedGeneStructure | null> => ipcRenderer.invoke('structure:update', id, patch),
  deleteSavedStructure: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('structure:delete', id),
  saveStructureJpgFile: (destinationPath: string, base64Data: string): Promise<string> =>
    ipcRenderer.invoke('structure:saveJpgFile', destinationPath, base64Data),

  // RStudio Integration
  inspectRStudio: (): Promise<RStudioInfo> => ipcRenderer.invoke('rstudio:inspect'),
  setRStudioPath: (exePath: string | null): Promise<RStudioInfo> =>
    ipcRenderer.invoke('rstudio:setPath', exePath),
  getRStudioWorkspaceStatus: (projectId: string): Promise<RStudioWorkspaceStatus> =>
    ipcRenderer.invoke('rstudio:workspaceStatus', projectId),
  initRStudioWorkspace: (
    projectId: string,
    opts?: { syncRLibrary?: boolean; overwriteScript?: boolean }
  ): Promise<RStudioWorkspaceStatus> => ipcRenderer.invoke('rstudio:initWorkspace', projectId, opts),
  openProjectInRStudio: (projectId: string): Promise<RStudioWorkspaceStatus> =>
    ipcRenderer.invoke('rstudio:openProject', projectId),
  openScriptInRStudio: (scriptPath: string): Promise<boolean> =>
    ipcRenderer.invoke('rstudio:openScript', scriptPath),
  openExtractionInRStudio: (projectId: string, extractionId: string): Promise<string> =>
    ipcRenderer.invoke('rstudio:openExtraction', projectId, extractionId),
};

contextBridge.exposeInMainWorld('genomeXtract', api);
