import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type {
  AppSettings,
  CloudBackupSelection,
  ExtractionChromosomeGenes,
  ExtractionHistoryItem,
  FastaValidationReport,
  GeneHierarchyDetail,
  GenomeProject,
  Gff3ValidationReport,
  IndexResult,
  SplitResult,
} from '../../shared/types';
import { DatabaseService } from '../db/database';
import { JobManager } from '../services/jobManager';
import { RuntimeManager } from '../services/runtimeManager';
import { RStudioManager } from '../services/rstudioManager';
import {
  cleanupTempDirectory,
  createZipArchive,
  ensureProjectDirectoryTree,
  getProjectSubdirs,
  parseGenesByChromosomeFromCsv,
  readFilePreview,
} from '../services/fileManager';
import {
  validateDirectoryPath,
  validateExistingFilePath,
  validateFastaPath,
  validateGff3Path,
} from '../services/security';
import { CloudBackupService } from '../services/cloud/CloudBackupService';

export interface AppServices {
  db: DatabaseService;
  jobManager: JobManager;
  runtimeManager: RuntimeManager;
  cloudService: CloudBackupService;
  tempDir: string;
  defaultSettings: AppSettings;
  getWindow: () => BrowserWindow | null;
}

const createProjectSchema = z.object({
  name: z.string().min(1).max(120),
  organism: z.string().min(1).max(160),
  species: z.string().min(1).max(160),
  assemblyVersion: z.string().min(1).max(100),
  description: z.string().max(1000).optional(),
  baseDirectory: z.string().optional(),
});

const extractionSchema = z.object({
  projectId: z.string().min(1),
  selectionMode: z.enum(['genes', 'transcripts', 'chromosome', 'region']),
  geneIds: z.array(z.string()).optional(),
  transcriptIds: z.array(z.string()).optional(),
  chromosome: z.string().optional(),
  regionStart: z.number().int().positive().optional(),
  regionEnd: z.number().int().positive().optional(),
  extractTypes: z
    .array(z.enum(['gene', 'transcript', 'cds', 'protein', 'flanks', 'promoter', 'exon', 'intron', 'utr']))
    .min(1),
  outputDir: z.string().optional(),
  label: z.string().max(160).optional(),
  geneticCode: z.number().int().min(1).max(33).optional(),
  requireCompleteCds: z.boolean().optional(),
  includeHeaderMetadata: z.boolean().optional(),
  upstreamBp: z.number().int().min(0).max(50000).optional(),
  downstreamBp: z.number().int().min(0).max(50000).optional(),
  promoterBp: z.number().int().min(0).max(50000).optional(),
  makeZip: z.boolean().optional(),
});

export function registerIpcHandlers(svc: AppServices): void {
  const { db, jobManager, runtimeManager, cloudService, defaultSettings, tempDir, getWindow } = svc;

  const getActiveRConfig = async () => {
    const settings = db.getSettings(defaultSettings);
    const discovered = await runtimeManager.discoverWindowsRExecutables();
    const exe = runtimeManager.resolveActiveExecutable(
      settings.rRuntimeMode,
      settings.customRExecutable,
      discovered
    );
    if (!exe) {
      throw new Error(
        'No R installation detected. Open Runtime Manager to detect R or configure the managed R environment.'
      );
    }
    return {
      exe,
      managedLibDir: settings.rRuntimeMode === 'managed' ? settings.managedRLibraryDir : null,
      settings,
    };
  };

  // ---- System & Dialogs ----
  ipcMain.handle('system:appInfo', () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    userDataPath: app.getPath('userData'),
  }));

  ipcMain.handle('dialog:selectFasta', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select Reference Genome FASTA File',
      properties: ['openFile'],
      filters: [
        { name: 'FASTA Files', extensions: ['fa', 'fasta', 'fna', 'gz'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:selectGff3', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select GFF3 Annotation File',
      properties: ['openFile'],
      filters: [
        { name: 'GFF3 / GFF Files', extensions: ['gff3', 'gff', 'gz'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:selectDirectory', async (_e, title?: string) => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: title || 'Select Directory',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:selectExecutable', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select Rscript.exe',
      properties: ['openFile'],
      filters: [{ name: 'Windows Executable', extensions: ['exe'] }],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle(
    'dialog:saveFile',
    async (_e, defaultName: string, filters: Array<{ name: string; extensions: string[] }>) => {
      const win = getWindow();
      const res = await dialog.showSaveDialog(win!, {
        defaultPath: defaultName,
        filters,
      });
      return res.canceled || !res.filePath ? null : res.filePath;
    }
  );

  ipcMain.handle('system:showInFolder', (_e, targetPath: string) => {
    const resolved = path.resolve(targetPath);
    if (!fs.existsSync(resolved)) throw new Error(`Path does not exist: ${resolved}`);
    shell.showItemInFolder(resolved);
    return true;
  });

  ipcMain.handle('system:readFilePreview', (_e, filePath: string, maxBytes?: number) => {
    const resolved = validateExistingFilePath(filePath);
    return readFilePreview(resolved, maxBytes ?? 131072);
  });

  ipcMain.handle('system:copyFileTo', (_e, sourcePath: string, destPath: string) => {
    const src = validateExistingFilePath(sourcePath);
    const dst = path.resolve(destPath);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return dst;
  });

  ipcMain.handle('system:cleanupTemp', () => {
    return { removedCount: cleanupTempDirectory(tempDir) };
  });

  // ---- Settings & Dashboard ----
  ipcMain.handle('settings:get', () => db.getSettings(defaultSettings));
  ipcMain.handle('settings:save', (_e, patch: Partial<AppSettings>) => {
    db.saveSettings(patch);
    return db.getSettings(defaultSettings);
  });
  ipcMain.handle('dashboard:stats', () => db.getDashboardStats());

  // ---- Projects ----
  ipcMain.handle('projects:list', () => db.listProjects());

  ipcMain.handle('projects:create', (_e, rawInput: unknown) => {
    const parsed = createProjectSchema.parse(rawInput);
    const settings = db.getSettings(defaultSettings);
    const baseDir = validateDirectoryPath(parsed.baseDirectory || settings.defaultProjectsDir);
    fs.mkdirSync(baseDir, { recursive: true });

    const dirs = ensureProjectDirectoryTree(baseDir, parsed.name);
    const now = new Date().toISOString();
    const project: GenomeProject = {
      id: `proj_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`,
      name: parsed.name.trim(),
      organism: parsed.organism.trim(),
      species: parsed.species.trim(),
      assemblyVersion: parsed.assemblyVersion.trim(),
      description: parsed.description?.trim() ?? '',
      projectDir: dirs.projectDir,
      referenceFastaPath: null,
      referenceFastaSize: null,
      referenceFastaCompressed: false,
      faiIndexPath: null,
      faiValid: false,
      gff3Path: null,
      gff3Size: null,
      status: 'active',
      cloudBackupStatus: 'none',
      lastBackupAt: null,
      createdAt: now,
      updatedAt: now,
    };
    return db.createProject(project);
  });

  ipcMain.handle('projects:update', (_e, id: string, patch: Partial<GenomeProject>) => {
    return db.updateProject(id, patch);
  });

  ipcMain.handle('projects:delete', (_e, id: string) => {
    db.deleteProject(id);
    return true;
  });

  ipcMain.handle('projects:exportZip', async (_e, projectId: string, destinationZipPath: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    const subdirs = getProjectSubdirs(project);
    const metaPath = path.join(subdirs.cacheDir, 'project_export_metadata.json');
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          project,
          chromosomes: db.listChromosomes(projectId),
          extractionHistory: db.listExtractionHistory(projectId),
        },
        null,
        2
      ),
      'utf8'
    );
    const entries = [
      { sourcePath: metaPath, archiveName: 'project_metadata.json' },
      { sourcePath: subdirs.chromosomesDir, archiveName: 'FASTA_Chromosomes' },
      { sourcePath: subdirs.reportsDir, archiveName: 'Reports' },
      { sourcePath: subdirs.extractionsDir, archiveName: 'Extractions' },
    ];
    return createZipArchive(entries, path.resolve(destinationZipPath));
  });

  // ---- FASTA & Chromosomes ----
  ipcMain.handle(
    'fasta:import',
    async (_e, projectId: string, rawFastaPath: string, copyIntoProject = false) => {
      const project = db.getProject(projectId);
      if (!project) throw new Error('Project not found.');
      const validatedSrc = validateFastaPath(rawFastaPath);
      const subdirs = getProjectSubdirs(project);

      let activeFastaPath = validatedSrc;
      if (copyIntoProject) {
        const dest = path.join(subdirs.referenceDir, path.basename(validatedSrc));
        if (path.resolve(dest) !== path.resolve(validatedSrc)) {
          fs.copyFileSync(validatedSrc, dest);
        }
        activeFastaPath = dest;
      }

      const { exe, managedLibDir, settings } = await getActiveRConfig();
      const { data } = await jobManager.runRJob<FastaValidationReport>({
        projectId: project.id,
        projectName: project.name,
        jobType: 'fasta_validation',
        rExecutable: exe,
        managedLibDir,
        action: 'validate_fasta',
        params: {
          fastaPath: activeFastaPath,
          chunkLines: settings.streamChunkLines,
        },
        outputPath: activeFastaPath,
        initialMessage: `Validating FASTA: ${path.basename(activeFastaPath)}`,
      });

      const existingFai = `${activeFastaPath}.fai`;
      const hasFai = fs.existsSync(existingFai);

      db.updateProject(project.id, {
        referenceFastaPath: activeFastaPath,
        referenceFastaSize: data.fileSizeBytes,
        referenceFastaCompressed: data.isCompressed,
        faiIndexPath: hasFai ? existingFai : null,
        faiValid: false,
      });

      db.replaceChromosomes(
        project.id,
        data.records.map((r) => ({
          seqId: r.seqId,
          header: r.header,
          recordIndex: r.recordIndex,
          length: r.length,
          gcContent: r.gcContent,
          nCount: r.nCount,
          selected: true,
          validationStatus: r.validationStatus,
          validationMessage: r.validationMessage,
          splitFilePath: null,
          splitFileSize: null,
          splitVerified: false,
        }))
      );

      return data;
    }
  );

  ipcMain.handle('fasta:listChromosomes', (_e, projectId: string) => {
    return db.listChromosomes(projectId);
  });

  ipcMain.handle('fasta:setChromosomeSelection', (_e, projectId: string, selectedSeqIds: string[]) => {
    db.setChromosomeSelection(projectId, selectedSeqIds);
    return db.listChromosomes(projectId);
  });

  ipcMain.handle('fasta:splitChromosomes', async (_e, projectId: string, selectedSeqIds?: string[]) => {
    const project = db.getProject(projectId);
    if (!project || !project.referenceFastaPath) {
      throw new Error('Project does not have an imported reference FASTA file.');
    }
    const subdirs = getProjectSubdirs(project);
    const { exe, managedLibDir, settings } = await getActiveRConfig();

    const { data } = await jobManager.runRJob<SplitResult>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'fasta_splitting',
      rExecutable: exe,
      managedLibDir,
      action: 'split_chromosomes',
      params: {
        fastaPath: project.referenceFastaPath,
        outputDir: subdirs.chromosomesDir,
        reportsDir: subdirs.reportsDir,
        selectedSeqIds: selectedSeqIds && selectedSeqIds.length > 0 ? selectedSeqIds : null,
        chunkLines: settings.streamChunkLines,
      },
      outputPath: subdirs.chromosomesDir,
      initialMessage: 'Splitting FASTA into chromosome-wise files...',
    });

    db.updateChromosomeSplitInfo(
      project.id,
      data.splitFiles.map((sf) => ({
        seqId: sf.seqId,
        filePath: sf.filePath,
        sizeBytes: sf.sizeBytes,
        verified: sf.verified,
      }))
    );

    return data;
  });

  ipcMain.handle('fasta:exportSplitZip', async (_e, projectId: string, destinationZipPath: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    const chroms = db.listChromosomes(projectId).filter((c) => c.splitFilePath && fs.existsSync(c.splitFilePath));
    if (chroms.length === 0) {
      throw new Error('No split chromosome FASTA files exist yet for this project.');
    }
    const subdirs = getProjectSubdirs(project);
    const entries = chroms.map((c) => ({
      sourcePath: c.splitFilePath!,
      archiveName: `FASTA_Chromosomes/${path.basename(c.splitFilePath!)}`,
    }));
    const summaryCsv = path.join(subdirs.reportsDir, 'chromosome_summary.csv');
    const reportTxt = path.join(subdirs.reportsDir, 'splitting_report.txt');
    if (fs.existsSync(summaryCsv)) entries.push({ sourcePath: summaryCsv, archiveName: 'Reports/chromosome_summary.csv' });
    if (fs.existsSync(reportTxt)) entries.push({ sourcePath: reportTxt, archiveName: 'Reports/splitting_report.txt' });

    return createZipArchive(entries, path.resolve(destinationZipPath));
  });

  ipcMain.handle('fasta:indexGenome', async (_e, projectId: string, force = false) => {
    const project = db.getProject(projectId);
    if (!project || !project.referenceFastaPath) {
      throw new Error('Import a reference FASTA file before indexing.');
    }
    const subdirs = getProjectSubdirs(project);
    const { exe, managedLibDir } = await getActiveRConfig();

    const { data } = await jobManager.runRJob<IndexResult>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'fasta_indexing',
      rExecutable: exe,
      managedLibDir,
      action: 'index_fasta',
      params: {
        fastaPath: project.referenceFastaPath,
        workingDir: subdirs.referenceDir,
        force,
      },
      outputPath: subdirs.referenceDir,
      initialMessage: 'Building .fai index via Rsamtools...',
    });

    db.updateProject(project.id, {
      faiIndexPath: data.faiPath,
      faiValid: data.valid,
    });

    return data;
  });

  ipcMain.handle('fasta:validateIndex', async (_e, projectId: string) => {
    const project = db.getProject(projectId);
    if (!project || !project.referenceFastaPath || !project.faiIndexPath) {
      return { valid: false, reason: 'No .fai index registered for this project.' };
    }
    const targetFa = project.faiIndexPath.replace(/\.fai$/i, '');
    const { exe, managedLibDir } = await getActiveRConfig();
    const { data } = await jobManager.runRJob<{ valid: boolean; reason: string | null; recordCount: number }>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'fasta_indexing',
      rExecutable: exe,
      managedLibDir,
      action: 'validate_fai',
      params: {
        fastaPath: targetFa,
        faiPath: project.faiIndexPath,
      },
      initialMessage: 'Validating .fai index...',
    });
    db.updateProject(project.id, { faiValid: data.valid });
    return data;
  });

  // ---- GFF3 & Exploration ----
  ipcMain.handle(
    'gff3:import',
    async (_e, projectId: string, rawGff3Path: string, copyIntoProject = false) => {
      const project = db.getProject(projectId);
      if (!project) throw new Error('Project not found.');
      const validatedSrc = validateGff3Path(rawGff3Path);
      const subdirs = getProjectSubdirs(project);

      let activeGffPath = validatedSrc;
      if (copyIntoProject) {
        const dest = path.join(subdirs.referenceDir, path.basename(validatedSrc));
        if (path.resolve(dest) !== path.resolve(validatedSrc)) {
          fs.copyFileSync(validatedSrc, dest);
        }
        activeGffPath = dest;
      }

      const { exe, managedLibDir } = await getActiveRConfig();
      const { data } = await jobManager.runRJob<{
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
        genes: Array<{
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
        }>;
        durationMs: number;
      }>({
        projectId: project.id,
        projectName: project.name,
        jobType: 'gff3_parsing',
        rExecutable: exe,
        managedLibDir,
        action: 'parse_gff3',
        params: {
          gff3Path: activeGffPath,
          cacheDir: subdirs.cacheDir,
        },
        outputPath: activeGffPath,
        initialMessage: `Parsing GFF3 annotations: ${path.basename(activeGffPath)}`,
      });

      db.updateProject(project.id, {
        gff3Path: activeGffPath,
        gff3Size: data.fileSizeBytes,
      });

      db.replaceGenes(
        project.id,
        data.genes.map((g) => ({
          ...g,
          attributesJson: '{}',
        }))
      );

      // Run compatibility validation automatically against project FASTA chromosomes
      const chroms = db.listChromosomes(project.id).map((c) => ({ seqId: c.seqId, length: c.length }));
      const valRun = await jobManager.runRJob<Gff3ValidationReport>({
        projectId: project.id,
        projectName: project.name,
        jobType: 'annotation_validation',
        rExecutable: exe,
        managedLibDir,
        action: 'validate_annotations',
        params: {
          gff3Path: activeGffPath,
          chromosomes: chroms,
        },
        initialMessage: 'Comparing GFF3 seqids with reference FASTA chromosomes...',
      });

      return { parseSummary: data, validation: valRun.data };
    }
  );

  ipcMain.handle('gff3:validate', async (_e, projectId: string) => {
    const project = db.getProject(projectId);
    if (!project || !project.gff3Path) {
      throw new Error('Project does not have an imported GFF3 file.');
    }
    const chroms = db.listChromosomes(project.id).map((c) => ({ seqId: c.seqId, length: c.length }));
    const { exe, managedLibDir } = await getActiveRConfig();
    const { data } = await jobManager.runRJob<Gff3ValidationReport>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'annotation_validation',
      rExecutable: exe,
      managedLibDir,
      action: 'validate_annotations',
      params: {
        gff3Path: project.gff3Path,
        chromosomes: chroms,
      },
    });
    return data;
  });

  ipcMain.handle('gff3:queryGenes', (_e, params) => {
    return db.queryGenes(params);
  });

  ipcMain.handle('gff3:geneHierarchy', async (_e, projectId: string, geneId: string) => {
    const project = db.getProject(projectId);
    if (!project || !project.gff3Path) throw new Error('No GFF3 loaded for this project.');
    const subdirs = getProjectSubdirs(project);
    const { exe, managedLibDir } = await getActiveRConfig();
    const { data } = await jobManager.runRJob<GeneHierarchyDetail>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'gff3_parsing',
      rExecutable: exe,
      managedLibDir,
      action: 'gene_hierarchy',
      params: {
        gff3Path: project.gff3Path,
        geneId,
        cacheDir: subdirs.cacheDir,
      },
      initialMessage: `Loading transcript hierarchy for ${geneId}...`,
    });
    return data;
  });

  ipcMain.handle('gff3:exploreChromosome', async (_e, params) => {
    const project = db.getProject(params.projectId);
    if (!project || !project.gff3Path) throw new Error('No GFF3 loaded for this project.');
    const subdirs = getProjectSubdirs(project);
    const { exe, managedLibDir } = await getActiveRConfig();
    const { data } = await jobManager.runRJob({
      projectId: project.id,
      projectName: project.name,
      jobType: 'gff3_parsing',
      rExecutable: exe,
      managedLibDir,
      action: 'explore_chromosome',
      params: {
        gff3Path: project.gff3Path,
        seqId: params.seqId,
        chromLength: params.chromLength,
        regionStart: params.regionStart,
        regionEnd: params.regionEnd,
        bins: params.bins ?? 40,
        cacheDir: subdirs.cacheDir,
      },
      initialMessage: `Inspecting genomic features on ${params.seqId}...`,
    });
    return data;
  });

  ipcMain.handle(
    'gff3:exportGenesCsv',
    (_e, projectId: string, geneIds: string[], destinationPath: string) => {
      const { items } = db.queryGenes({ projectId, page: 1, pageSize: 100000 });
      const selectedSet = new Set(geneIds);
      const filtered = geneIds.length > 0 ? items.filter((g) => selectedSet.has(g.geneId)) : items;
      const lines = [
        'gene_id,gene_name,seqid,start,end,strand,length,biotype,transcript_count,exon_count,cds_count',
        ...filtered.map((g) =>
          [
            g.geneId,
            `"${g.geneName.replace(/"/g, '""')}"`,
            g.seqId,
            g.start,
            g.end,
            g.strand,
            g.length,
            g.biotype ?? '',
            g.transcriptCount,
            g.exonCount,
            g.cdsCount,
          ].join(',')
        ),
      ];
      fs.writeFileSync(path.resolve(destinationPath), lines.join('\n'), 'utf8');
      return { exportedCount: filtered.length, filePath: path.resolve(destinationPath) };
    }
  );

  // ---- Sequence Extraction & Results ----
  ipcMain.handle('extraction:run', async (_e, rawReq: unknown) => {
    const req = extractionSchema.parse(rawReq);
    const project = db.getProject(req.projectId);
    if (!project) throw new Error('Project not found.');
    if (!project.referenceFastaPath) throw new Error('Project has no reference FASTA file.');
    if (!project.gff3Path) throw new Error('Project has no GFF3 annotation file.');

    const subdirs = getProjectSubdirs(project);
    const runId = `ext_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    const outDir = req.outputDir
      ? path.join(validateDirectoryPath(req.outputDir), runId)
      : path.join(subdirs.extractionsDir, runId);

    const { exe, managedLibDir } = await getActiveRConfig();
    const { job, data } = await jobManager.runRJob<{
      selectedGenesCount: number;
      extractedGenesCount: number;
      extractedTranscriptsCount: number;
      cdsCount: number;
      proteinCount: number;
      genesByChromosome?: ExtractionChromosomeGenes[];
      outputDir: string;
      geneFastaPath: string | null;
      transcriptFastaPath: string | null;
      cdsFastaPath: string | null;
      proteinFastaPath: string | null;
      annotationCsvPath: string | null;
      reportPath: string | null;
      zipArchivePath?: string | null;
      successCount: number;
      failureCount: number;
      warnings: string[];
      durationMs: number;
    }>({
      projectId: project.id,
      projectName: project.name,
      jobType: 'batch_extraction',
      rExecutable: exe,
      managedLibDir,
      action: 'extract_sequences',
      params: {
        fastaPath: project.referenceFastaPath,
        gff3Path: project.gff3Path,
        outputDir: outDir,
        projectName: project.name,
        assemblyVersion: project.assemblyVersion,
        selectionMode: req.selectionMode,
        geneIds: req.geneIds ?? [],
        transcriptIds: req.transcriptIds ?? [],
        chromosome: req.chromosome ?? null,
        regionStart: req.regionStart ?? null,
        regionEnd: req.regionEnd ?? null,
        extractTypes: req.extractTypes,
        geneticCode: req.geneticCode ?? 1,
        requireCompleteCds: req.requireCompleteCds ?? true,
        includeHeaderMeta: req.includeHeaderMetadata ?? true,
        upstreamBp: req.upstreamBp ?? 2000,
        downstreamBp: req.downstreamBp ?? 2000,
        promoterBp: req.promoterBp ?? 2000,
        makeZip: req.makeZip ?? false,
        cacheDir: subdirs.cacheDir,
        indexWorkingDir: subdirs.referenceDir,
      },
      outputPath: outDir,
      initialMessage: `Extracting ${req.extractTypes.join(', ')} sequences...`,
    });

    const genesByChromosome =
      Array.isArray(data.genesByChromosome) && data.genesByChromosome.length > 0
        ? data.genesByChromosome
        : data.annotationCsvPath
          ? parseGenesByChromosomeFromCsv(data.annotationCsvPath)
          : [];

    const historyItem: ExtractionHistoryItem = {
      id: runId,
      jobId: job.id,
      projectId: project.id,
      projectName: project.name,
      assemblyVersion: project.assemblyVersion,
      label: req.label?.trim() || null,
      sortOrder: db.getNextExtractionSortOrder(),
      selectionMode: req.selectionMode,
      extractTypes: req.extractTypes,
      genesByChromosome,
      selectedGenesCount: data.selectedGenesCount,
      extractedTranscriptsCount: data.extractedTranscriptsCount,
      cdsCount: data.cdsCount,
      successCount: data.successCount,
      failureCount: data.failureCount,
      outputDir: data.outputDir,
      geneFastaPath: data.geneFastaPath,
      transcriptFastaPath: data.transcriptFastaPath,
      cdsFastaPath: data.cdsFastaPath,
      proteinFastaPath: data.proteinFastaPath,
      annotationCsvPath: data.annotationCsvPath,
      reportPath: data.reportPath,
      zipArchivePath: data.zipArchivePath ?? null,
      durationMs: data.durationMs,
      warnings: data.warnings || [],
      createdAt: new Date().toISOString(),
    };
    db.insertExtractionHistory(historyItem);
    return historyItem;
  });

  ipcMain.handle('extraction:history', (_e, projectId?: string) => {
    const items = db.listExtractionHistory(projectId);
    return items.map((item) => {
      if (item.genesByChromosome.length === 0 && item.annotationCsvPath) {
        const parsed = parseGenesByChromosomeFromCsv(item.annotationCsvPath);
        if (parsed.length > 0) {
          db.updateExtractionHistory(item.id, { genesByChromosome: parsed });
          return { ...item, genesByChromosome: parsed };
        }
      }
      return item;
    });
  });

  ipcMain.handle(
    'extraction:update',
    (_e, extractionId: string, patch: { label?: string | null; sortOrder?: number }) => {
      const cleanedLabel =
        patch.label !== undefined ? (patch.label ? patch.label.trim().slice(0, 160) : null) : undefined;
      return db.updateExtractionHistory(extractionId, {
        ...(cleanedLabel !== undefined ? { label: cleanedLabel } : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
      });
    }
  );

  ipcMain.handle('extraction:reorder', (_e, orderedIds: string[]) => {
    if (!Array.isArray(orderedIds)) throw new Error('orderedIds must be an array.');
    db.reorderExtractionHistory(orderedIds);
    return true;
  });

  ipcMain.handle('extraction:delete', (_e, extractionId: string, deleteFiles = false) => {
    const deleted = db.deleteExtractionHistory(extractionId);
    if (!deleted) return false;
    if (deleteFiles && deleted.outputDir) {
      const resolved = path.resolve(deleted.outputDir);
      const root = path.parse(resolved).root;
      if (
        resolved !== root &&
        path.basename(resolved) === deleted.id &&
        fs.existsSync(resolved)
      ) {
        fs.rmSync(resolved, { recursive: true, force: true });
      }
    }
    return true;
  });

  ipcMain.handle('extraction:exportZip', async (_e, extractionId: string, destinationZipPath: string) => {
    const item = db.listExtractionHistory().find((x) => x.id === extractionId);
    if (!item) throw new Error('Extraction record not found.');
    const candidates = [
      item.geneFastaPath,
      item.transcriptFastaPath,
      item.cdsFastaPath,
      item.proteinFastaPath,
      item.annotationCsvPath,
      item.reportPath,
    ].filter((p): p is string => Boolean(p && fs.existsSync(p)));

    const entries = candidates.map((p) => ({ sourcePath: p, archiveName: path.basename(p) }));

    // Include any gene structure JPG images from 06_Gene_Structure/ as separate files in the ZIP
    if (item.outputDir) {
      const structDir = path.join(item.outputDir, '06_Gene_Structure');
      if (fs.existsSync(structDir)) {
        for (const fname of fs.readdirSync(structDir)) {
          if (/\.(jpe?g|png)$/i.test(fname)) {
            const fullImg = path.join(structDir, fname);
            if (fs.statSync(fullImg).isFile()) {
              entries.push({ sourcePath: fullImg, archiveName: path.join('06_Gene_Structure', fname) });
            }
          }
        }
      }
    }

    const res = await createZipArchive(entries, path.resolve(destinationZipPath));
    db.updateExtractionZip(extractionId, res.zipPath);
    return res;
  });

  ipcMain.handle(
    'extraction:saveStructureImages',
    async (
      _e,
      extractionId: string,
      images: Array<{ fileName: string; base64Data: string }>,
      rebuildZip = false
    ) => {
      const item = db.listExtractionHistory().find((x) => x.id === extractionId);
      if (!item || !item.outputDir) throw new Error('Extraction record or output directory not found.');
      if (!Array.isArray(images) || images.length === 0) {
        return { savedPaths: [] as string[], zipArchivePath: item.zipArchivePath ?? null };
      }

      const structDir = path.join(item.outputDir, '06_Gene_Structure');
      fs.mkdirSync(structDir, { recursive: true });
      const savedPaths: string[] = [];

      for (const img of images) {
        const safeName = path.basename(img.fileName).replace(/[^a-zA-Z0-9._-]+/g, '_');
        const finalName = /\.(jpe?g)$/i.test(safeName) ? safeName : `${safeName}.jpg`;
        const destPath = path.join(structDir, finalName);
        fs.writeFileSync(destPath, Buffer.from(img.base64Data, 'base64'));
        savedPaths.push(destPath);
      }

      let zipArchivePath = item.zipArchivePath ?? null;
      if (rebuildZip || (zipArchivePath && fs.existsSync(zipArchivePath))) {
        const targetZip =
          zipArchivePath ||
          path.join(path.dirname(item.outputDir), `${path.basename(item.outputDir)}.zip`);
        const zipEntries: Array<{ sourcePath: string; archiveName: string }> = [];
        const walkDir = (dirPath: string, relPrefix: string) => {
          for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
            const full = path.join(dirPath, entry.name);
            const rel = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
            if (entry.isDirectory()) {
              walkDir(full, rel);
            } else if (entry.isFile()) {
              zipEntries.push({ sourcePath: full, archiveName: rel });
            }
          }
        };
        walkDir(item.outputDir, path.basename(item.outputDir));
        if (zipEntries.length > 0) {
          const res = await createZipArchive(zipEntries, targetZip);
          zipArchivePath = res.zipPath;
          db.updateExtractionZip(extractionId, zipArchivePath);
        }
      }

      return { savedPaths, zipArchivePath };
    }
  );

  // ---- Background Jobs ----
  ipcMain.handle('jobs:list', (_e, projectId?: string) => db.listJobs(projectId));
  ipcMain.handle('jobs:cancel', (_e, jobId: string) => jobManager.cancelJob(jobId));
  ipcMain.handle('jobs:readLog', (_e, jobId: string) => jobManager.readJobLog(jobId));

  // ---- R Runtime Manager ----
  ipcMain.handle('runtime:inspect', async () => {
    const s = db.getSettings(defaultSettings);
    return runtimeManager.inspectRuntime(s.rRuntimeMode, s.customRExecutable, s.managedRLibraryDir);
  });

  ipcMain.handle(
    'runtime:switchMode',
    async (_e, mode: 'existing' | 'managed', customExe?: string | null) => {
      db.saveSettings({
        rRuntimeMode: mode,
        ...(customExe !== undefined ? { customRExecutable: customExe } : {}),
      });
      const s = db.getSettings(defaultSettings);
      return runtimeManager.inspectRuntime(s.rRuntimeMode, s.customRExecutable, s.managedRLibraryDir);
    }
  );

  ipcMain.handle(
    'runtime:installDependencies',
    async (
      _e,
      params: { targetLibDir?: string; packages?: string[]; localRepo?: string | null }
    ) => {
      const s = db.getSettings(defaultSettings);
      const discovered = await runtimeManager.discoverWindowsRExecutables();
      const exe = runtimeManager.resolveActiveExecutable(
        s.rRuntimeMode,
        s.customRExecutable,
        discovered
      );
      if (!exe) {
        throw new Error('No Rscript executable found. Install R 4.3+ for Windows first.');
      }
      const targetLib = params.targetLibDir || s.managedRLibraryDir;
      fs.mkdirSync(targetLib, { recursive: true });

      const { data } = await jobManager.runRJob({
        projectId: null,
        projectName: 'System Runtime',
        jobType: 'runtime_install',
        rExecutable: exe,
        managedLibDir: targetLib,
        action: 'install_dependencies',
        params: {
          targetLibDir: targetLib,
          packages: params.packages ?? null,
          localRepo: params.localRepo ?? null,
        },
        outputPath: targetLib,
        initialMessage: `Installing Bioconductor dependencies into isolated library: ${targetLib}`,
      });

      // Switch to managed mode only after explicit user action installed into managed library
      db.saveSettings({ rRuntimeMode: 'managed', managedRLibraryDir: targetLib });
      return data;
    }
  );

  // ---- Cloud Backup ----
  ipcMain.handle('cloud:getConfig', () => cloudService.getConfig());
  ipcMain.handle('cloud:saveConfig', (_e, cfg) => cloudService.saveConfig(cfg));
  ipcMain.handle('cloud:clearCredentials', () => cloudService.clearCredentials());
  ipcMain.handle('cloud:testConnection', () => cloudService.testConnection());
  ipcMain.handle('cloud:listBackups', (_e, projectId?: string) => db.listCloudBackups(projectId));

  ipcMain.handle('cloud:runBackup', async (_e, selection: CloudBackupSelection) => {
    const project = db.getProject(selection.projectId);
    if (!project) throw new Error('Project not found.');
    let job = jobManager.createManualJob({
      projectId: project.id,
      projectName: project.name,
      jobType: 'cloud_backup',
      progressMessage: 'Starting cloud backup...',
    });
    try {
      const rec = await cloudService.runBackup(project, selection, (pct, msg) => {
        job = jobManager.updateJobProgress(job, pct, msg);
      });
      jobManager.completeJob(job, rec.remoteLocation, rec);
      return rec;
    } catch (err) {
      jobManager.failJob(job, err);
      throw err;
    }
  });

  ipcMain.handle('cloud:restore', async (_e, projectId: string, destinationDir: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    return cloudService.restoreProjectFiles(project, validateDirectoryPath(destinationDir));
  });

  ipcMain.handle('cloud:deleteBackup', async (_e, projectId: string) => {
    return cloudService.deleteRemoteBackup(projectId);
  });

  // ---- Saved Gene Structures ----
  ipcMain.handle('structure:list', (_e, projectId?: string) => db.listSavedStructures(projectId));

  ipcMain.handle('structure:save', (_e, item: unknown) => {
    const s = item as Parameters<typeof db.insertSavedStructure>[0];
    db.insertSavedStructure(s);
    return s;
  });

  ipcMain.handle(
    'structure:update',
    (_e, id: string, patch: { label?: string; note?: string }) =>
      db.updateSavedStructure(id, patch)
  );

  ipcMain.handle('structure:delete', (_e, id: string) => db.deleteSavedStructure(id));

  ipcMain.handle('structure:saveJpgFile', (_e, destinationPath: string, base64Data: string) => {
    const resolved = path.resolve(destinationPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, Buffer.from(base64Data, 'base64'));
    return resolved;
  });

  // ---- RStudio Integration ----
  const rstudioManager = new RStudioManager();

  ipcMain.handle('rstudio:inspect', async () => {
    const s = db.getSettings(defaultSettings);
    return rstudioManager.inspectRStudio(s.rstudioExecutablePath);
  });

  ipcMain.handle('rstudio:setPath', async (_e, exePath: string | null) => {
    const cleaned = exePath ? validateExistingFilePath(exePath) : null;
    db.saveSettings({ rstudioExecutablePath: cleaned });
    const s = db.getSettings(defaultSettings);
    return rstudioManager.inspectRStudio(s.rstudioExecutablePath);
  });

  ipcMain.handle('rstudio:workspaceStatus', (_e, projectId: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    return rstudioManager.getWorkspaceStatus(project);
  });

  ipcMain.handle(
    'rstudio:initWorkspace',
    (_e, projectId: string, opts?: { syncRLibrary?: boolean; overwriteScript?: boolean }) => {
      const project = db.getProject(projectId);
      if (!project) throw new Error('Project not found.');
      const s = db.getSettings(defaultSettings);
      const syncLib = opts?.syncRLibrary ? s.managedRLibraryDir : null;
      return rstudioManager.initWorkspace(project, {
        syncRLibraryPath: syncLib,
        overwriteScript: opts?.overwriteScript,
      });
    }
  );

  ipcMain.handle('rstudio:openProject', async (_e, projectId: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    const s = db.getSettings(defaultSettings);
    const info = await rstudioManager.inspectRStudio(s.rstudioExecutablePath);
    if (!info.executablePath) {
      throw new Error('RStudio executable not found. Link rstudio.exe first.');
    }
    const ws = rstudioManager.initWorkspace(project, {});
    rstudioManager.launchRStudio(info.executablePath, ws.rprojPath);
    return ws;
  });

  ipcMain.handle('rstudio:openScript', async (_e, scriptPath: string) => {
    const valid = validateExistingFilePath(scriptPath);
    const s = db.getSettings(defaultSettings);
    const info = await rstudioManager.inspectRStudio(s.rstudioExecutablePath);
    if (!info.executablePath) {
      throw new Error('RStudio executable not found. Link rstudio.exe first.');
    }
    rstudioManager.launchRStudio(info.executablePath, valid);
    return true;
  });

  ipcMain.handle('rstudio:openExtraction', async (_e, projectId: string, extractionId: string) => {
    const project = db.getProject(projectId);
    if (!project) throw new Error('Project not found.');
    const extraction = db.getExtractionHistoryItem(extractionId);
    if (!extraction) throw new Error('Extraction record not found.');
    const s = db.getSettings(defaultSettings);
    const info = await rstudioManager.inspectRStudio(s.rstudioExecutablePath);
    if (!info.executablePath) {
      throw new Error('RStudio executable not found. Link rstudio.exe first.');
    }
    const scriptPath = rstudioManager.createExtractionScript(project, extraction);
    rstudioManager.launchRStudio(info.executablePath, scriptPath);
    return scriptPath;
  });
}

