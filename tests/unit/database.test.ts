import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseService } from '../../electron/db/database';
import { ensureProjectDirectoryTree, parseGenesByChromosomeFromCsv } from '../../electron/services/fileManager';
import { LocalVaultAdapter } from '../../electron/services/cloud/LocalVaultAdapter';

describe('DatabaseService & LocalVaultAdapter', () => {
  let tmpDir: string;
  let db: DatabaseService;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-test-'));
    const schemaPath = path.resolve(__dirname, '../../electron/db/schema.sql');
    const wasmDir = path.resolve(__dirname, '../../node_modules/sql.js/dist');
    db = new DatabaseService(path.join(tmpDir, 'test.db'), schemaPath, wasmDir);
    await db.init();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('starts strictly empty with zero fabricated projects or stats', () => {
    expect(db.listProjects()).toEqual([]);
    const stats = db.getDashboardStats();
    expect(stats.totalProjects).toBe(0);
    expect(stats.totalChromosomes).toBe(0);
    expect(stats.totalAnnotatedGenes).toBe(0);
    expect(stats.totalExtractedSequences).toBe(0);
  });

  it('creates a project, stores chromosomes and genes, and queries them accurately', () => {
    const dirs = ensureProjectDirectoryTree(tmpDir, 'Test Wheat');
    const now = new Date().toISOString();
    const proj = db.createProject({
      id: 'proj_1',
      name: 'Test Wheat',
      organism: 'Wheat',
      species: 'Triticum aestivum',
      assemblyVersion: 'IWGSC-1.0',
      description: 'Test',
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
    });

    expect(proj.id).toBe('proj_1');
    db.replaceChromosomes('proj_1', [
      {
        seqId: 'chr1A',
        header: 'chr1A',
        recordIndex: 1,
        length: 500000,
        gcContent: 46.5,
        nCount: 10,
        selected: true,
        validationStatus: 'valid',
        validationMessage: null,
        splitFilePath: null,
        splitFileSize: null,
        splitVerified: false,
      },
    ]);

    db.replaceGenes('proj_1', [
      {
        geneId: 'TraesCS1A01G0001',
        geneName: 'GeneA',
        seqId: 'chr1A',
        source: 'IWGSC',
        start: 100,
        end: 2100,
        strand: '+',
        length: 2001,
        biotype: 'protein_coding',
        transcriptCount: 2,
        exonCount: 4,
        cdsCount: 3,
        attributesJson: '{}',
      },
    ]);

    const q = db.queryGenes({ projectId: 'proj_1', search: 'GeneA' });
    expect(q.total).toBe(1);
    expect(q.items[0].geneId).toBe('TraesCS1A01G0001');

    const stats = db.getDashboardStats();
    expect(stats.totalProjects).toBe(1);
    expect(stats.totalChromosomes).toBe(1);
    expect(stats.totalAnnotatedGenes).toBe(1);
    expect(stats.totalTranscripts).toBe(2);
  });

  it('supports LocalVaultAdapter upload, listing, restore, and delete', async () => {
    const vaultDir = path.join(tmpDir, 'vault');
    const adapter = new LocalVaultAdapter(vaultDir);
    const conn = await adapter.testConnection();
    expect(conn.ok).toBe(true);

    const srcFile = path.join(tmpDir, 'report.txt');
    fs.writeFileSync(srcFile, 'GenomeXtract test report', 'utf8');
    await adapter.uploadFile({
      localPath: srcFile,
      relativeKey: 'projects/p1/Reports/report.txt',
      sizeBytes: fs.statSync(srcFile).size,
      sha256: 'abc',
    });

    const objs = await adapter.listObjects('projects/p1/');
    expect(objs.length).toBe(1);

    const restoreDest = path.join(tmpDir, 'restored_report.txt');
    await adapter.downloadFile(objs[0].key, restoreDest);
    expect(fs.readFileSync(restoreDest, 'utf8')).toBe('GenomeXtract test report');

    const deleted = await adapter.deletePrefix('projects/p1/');
    expect(deleted).toBe(1);
  });

  it('supports extraction history chromosome-wise gene summaries, renaming, reordering, and deletion', () => {
    const dirs = ensureProjectDirectoryTree(tmpDir, 'Maize Test');
    const now = new Date().toISOString();
    db.createProject({
      id: 'proj_ext',
      name: 'Maize Test',
      organism: 'Maize',
      species: 'Zea mays',
      assemblyVersion: 'B73-v5',
      description: '',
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
    });

    const csvPath = path.join(tmpDir, 'annotation_summary.csv');
    fs.writeFileSync(
      csvPath,
      [
        'feature_id,feature_name,gene_id,type,seqid,start,end,strand,length,status,warning',
        'GENE001,AUX1,GENE001,gene,chr1,10,500,+,491,success,',
        'TX001,AUX1-T1,GENE001,transcript,chr1,10,500,+,400,success,',
        'GENE002,DREB2,GENE002,gene,chr2,100,900,-,801,success,',
      ].join('\n'),
      'utf8'
    );

    const parsed = parseGenesByChromosomeFromCsv(csvPath);
    expect(parsed).toEqual([
      { seqId: 'chr1', geneCount: 1, genes: [{ geneId: 'GENE001', geneName: 'AUX1' }] },
      { seqId: 'chr2', geneCount: 1, genes: [{ geneId: 'GENE002', geneName: 'DREB2' }] },
    ]);

    db.insertExtractionHistory({
      id: 'ext_1',
      jobId: 'job_1',
      projectId: 'proj_ext',
      projectName: 'Maize Test',
      assemblyVersion: 'B73-v5',
      label: 'First Run',
      sortOrder: 0,
      selectionMode: 'genes',
      extractTypes: ['gene', 'protein'],
      genesByChromosome: parsed,
      selectedGenesCount: 2,
      extractedTranscriptsCount: 1,
      cdsCount: 0,
      successCount: 3,
      failureCount: 0,
      outputDir: path.join(dirs.extractionsDir, 'ext_1'),
      geneFastaPath: null,
      transcriptFastaPath: null,
      cdsFastaPath: null,
      proteinFastaPath: null,
      annotationCsvPath: csvPath,
      reportPath: null,
      zipArchivePath: null,
      durationMs: 120,
      createdAt: '2026-01-01T00:00:00.000Z',
      warnings: [],
    });

    db.insertExtractionHistory({
      id: 'ext_2',
      jobId: 'job_2',
      projectId: 'proj_ext',
      projectName: 'Maize Test',
      assemblyVersion: 'B73-v5',
      label: null,
      sortOrder: db.getNextExtractionSortOrder(),
      selectionMode: 'chromosome',
      extractTypes: ['gene'],
      genesByChromosome: [{ seqId: 'chr1', geneCount: 1, genes: [{ geneId: 'GENE001', geneName: 'AUX1' }] }],
      selectedGenesCount: 1,
      extractedTranscriptsCount: 0,
      cdsCount: 0,
      successCount: 1,
      failureCount: 0,
      outputDir: path.join(dirs.extractionsDir, 'ext_2'),
      geneFastaPath: null,
      transcriptFastaPath: null,
      cdsFastaPath: null,
      proteinFastaPath: null,
      annotationCsvPath: null,
      reportPath: null,
      zipArchivePath: null,
      durationMs: 80,
      createdAt: '2026-01-02T00:00:00.000Z',
      warnings: [],
    });

    expect(db.listExtractionHistory('proj_ext').map((x) => x.id)).toEqual(['ext_2', 'ext_1']);

    // Reorder ext_1 first, ext_2 second
    db.reorderExtractionHistory(['ext_1', 'ext_2']);
    expect(db.listExtractionHistory('proj_ext').map((x) => x.id)).toEqual(['ext_1', 'ext_2']);

    // Rename ext_2
    const updated = db.updateExtractionHistory('ext_2', { label: 'Chr1 Whole Scan' });
    expect(updated?.label).toBe('Chr1 Whole Scan');

    // Delete ext_1
    const deletedItem = db.deleteExtractionHistory('ext_1');
    expect(deletedItem?.id).toBe('ext_1');
    expect(db.listExtractionHistory('proj_ext').map((x) => x.id)).toEqual(['ext_2']);
    expect(db.getDashboardStats().totalExtractedSequences).toBe(1);
  });
});

