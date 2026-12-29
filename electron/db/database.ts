import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { Database as SqlJsDatabase, SqlValue } from 'sql.js';
import type {
  AppSettings,
  ChromosomeRecord,
  CloudBackupRecord,
  ExtractionChromosomeGenes,
  ExtractionHistoryItem,
  GeneFeatureSummary,
  GeneHierarchyDetail,
  GenomeProject,
  ProcessingJob,
  SavedGeneStructure,
} from '../../shared/types';

export class DatabaseService {
  private db!: SqlJsDatabase;
  private dbPath: string;
  private schemaPath: string;
  private wasmLocateDir: string;

  constructor(dbPath: string, schemaPath: string, wasmLocateDir: string) {
    this.dbPath = dbPath;
    this.schemaPath = schemaPath;
    this.wasmLocateDir = wasmLocateDir;
  }

  async init(): Promise<void> {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const SQL = await initSqlJs({
      locateFile: (file: string) => {
        const candidate = path.join(this.wasmLocateDir, file);
        if (fs.existsSync(candidate)) return candidate;
        return require.resolve(`sql.js/dist/${file}`);
      },
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(new Uint8Array(fileBuffer));
    } else {
      this.db = new SQL.Database();
    }

    const schemaSql = fs.readFileSync(this.schemaPath, 'utf8');
    this.db.run(schemaSql);
    this.runMigrations();
    this.persist();
  }

  private runMigrations(): void {
    // extraction_history columns added in v2
    const cols = this.queryAll<{ name: string }>('PRAGMA table_info(extraction_history)');
    const colNames = new Set(cols.map((c) => String(c.name)));
    if (!colNames.has('label')) {
      this.db.run('ALTER TABLE extraction_history ADD COLUMN label TEXT');
    }
    if (!colNames.has('sort_order')) {
      this.db.run('ALTER TABLE extraction_history ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('genes_by_chromosome_json')) {
      this.db.run(
        "ALTER TABLE extraction_history ADD COLUMN genes_by_chromosome_json TEXT NOT NULL DEFAULT '[]'"
      );
    }

    // saved_gene_structures table added in v3
    this.db.run(`
      CREATE TABLE IF NOT EXISTS saved_gene_structures (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        gene_id TEXT NOT NULL,
        gene_name TEXT NOT NULL,
        chromosome TEXT NOT NULL,
        strand TEXT NOT NULL DEFAULT '.',
        gene_start INTEGER NOT NULL,
        gene_end INTEGER NOT NULL,
        transcript_count INTEGER NOT NULL DEFAULT 0,
        label TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        detail_json TEXT NOT NULL,
        svg_snapshot TEXT NOT NULL DEFAULT '',
        saved_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      )
    `);
    this.db.run(
      'CREATE INDEX IF NOT EXISTS idx_saved_structures_project ON saved_gene_structures(project_id, saved_at DESC)'
    );
  }

  private persist(): void {
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private execute(sql: string, params: SqlValue[] = [], save = true): void {
    this.db.run(sql, params);
    if (save) this.persist();
  }

  // ---- Settings ----
  getSettings(defaults: AppSettings): AppSettings {
    const rows = this.queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const parseJson = <T>(k: string, fallback: T): T => {
      const raw = map.get(k);
      if (raw === undefined) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    };
    return {
      defaultProjectsDir: parseJson('defaultProjectsDir', defaults.defaultProjectsDir),
      defaultOutputsDir: parseJson('defaultOutputsDir', defaults.defaultOutputsDir),
      rRuntimeMode: parseJson('rRuntimeMode', defaults.rRuntimeMode),
      customRExecutable: parseJson('customRExecutable', defaults.customRExecutable),
      managedRLibraryDir: parseJson('managedRLibraryDir', defaults.managedRLibraryDir),
      maxConcurrentJobs: parseJson('maxConcurrentJobs', defaults.maxConcurrentJobs),
      streamChunkLines: parseJson('streamChunkLines', defaults.streamChunkLines),
      cleanupTempOnExit: parseJson('cleanupTempOnExit', defaults.cleanupTempOnExit),
      cloudEnabled: parseJson('cloudEnabled', defaults.cloudEnabled),
      colorTheme: parseJson('colorTheme', defaults.colorTheme),
      rstudioExecutablePath: parseJson('rstudioExecutablePath', defaults.rstudioExecutablePath),
    };
  }

  saveSettings(partial: Partial<AppSettings>): void {
    const now = new Date().toISOString();
    for (const [key, value] of Object.entries(partial)) {
      if (value === undefined) continue;
      this.execute(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, JSON.stringify(value), now],
        false
      );
    }
    this.persist();
  }

  getSettingValue(key: string): string | null {
    const row = this.queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : null;
  }

  setSettingValue(key: string, value: string): void {
    const now = new Date().toISOString();
    this.execute(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, value, now]
    );
  }

  // ---- Projects ----
  private mapProject(r: Record<string, unknown>): GenomeProject {
    return {
      id: String(r.id),
      name: String(r.name),
      organism: String(r.organism),
      species: String(r.species),
      assemblyVersion: String(r.assembly_version),
      description: String(r.description ?? ''),
      projectDir: String(r.project_dir),
      referenceFastaPath: r.reference_fasta_path ? String(r.reference_fasta_path) : null,
      referenceFastaSize: r.reference_fasta_size !== null ? Number(r.reference_fasta_size) : null,
      referenceFastaCompressed: Boolean(r.reference_fasta_compressed),
      faiIndexPath: r.fai_index_path ? String(r.fai_index_path) : null,
      faiValid: Boolean(r.fai_valid),
      gff3Path: r.gff3_path ? String(r.gff3_path) : null,
      gff3Size: r.gff3_size !== null ? Number(r.gff3_size) : null,
      status: (r.status as GenomeProject['status']) || 'active',
      cloudBackupStatus: (r.cloud_backup_status as GenomeProject['cloudBackupStatus']) || 'none',
      lastBackupAt: r.last_backup_at ? String(r.last_backup_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listProjects(): GenomeProject[] {
    return this.queryAll('SELECT * FROM projects ORDER BY updated_at DESC').map((r) => this.mapProject(r));
  }

  getProject(id: string): GenomeProject | null {
    const row = this.queryOne('SELECT * FROM projects WHERE id = ?', [id]);
    return row ? this.mapProject(row) : null;
  }

  createProject(project: GenomeProject): GenomeProject {
    this.execute(
      `INSERT INTO projects (
        id, name, organism, species, assembly_version, description, project_dir,
        reference_fasta_path, reference_fasta_size, reference_fasta_compressed,
        fai_index_path, fai_valid, gff3_path, gff3_size, status,
        cloud_backup_status, last_backup_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        project.id,
        project.name,
        project.organism,
        project.species,
        project.assemblyVersion,
        project.description,
        project.projectDir,
        project.referenceFastaPath,
        project.referenceFastaSize,
        project.referenceFastaCompressed ? 1 : 0,
        project.faiIndexPath,
        project.faiValid ? 1 : 0,
        project.gff3Path,
        project.gff3Size,
        project.status,
        project.cloudBackupStatus,
        project.lastBackupAt,
        project.createdAt,
        project.updatedAt,
      ]
    );
    return project;
  }

  updateProject(id: string, patch: Partial<GenomeProject>): GenomeProject | null {
    const existing = this.getProject(id);
    if (!existing) return null;
    const merged: GenomeProject = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    this.execute(
      `UPDATE projects SET
        name = ?, organism = ?, species = ?, assembly_version = ?, description = ?,
        project_dir = ?, reference_fasta_path = ?, reference_fasta_size = ?,
        reference_fasta_compressed = ?, fai_index_path = ?, fai_valid = ?,
        gff3_path = ?, gff3_size = ?, status = ?, cloud_backup_status = ?,
        last_backup_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        merged.name,
        merged.organism,
        merged.species,
        merged.assemblyVersion,
        merged.description,
        merged.projectDir,
        merged.referenceFastaPath,
        merged.referenceFastaSize,
        merged.referenceFastaCompressed ? 1 : 0,
        merged.faiIndexPath,
        merged.faiValid ? 1 : 0,
        merged.gff3Path,
        merged.gff3Size,
        merged.status,
        merged.cloudBackupStatus,
        merged.lastBackupAt,
        merged.updatedAt,
        id,
      ]
    );
    return merged;
  }

  deleteProject(id: string): void {
    this.execute('DELETE FROM projects WHERE id = ?', [id]);
  }

  // ---- Chromosomes ----
  replaceChromosomes(projectId: string, records: Omit<ChromosomeRecord, 'id' | 'projectId'>[]): void {
    this.execute('DELETE FROM chromosomes WHERE project_id = ?', [projectId], false);
    const stmt = this.db.prepare(
      `INSERT INTO chromosomes (
        project_id, seq_id, header, record_index, length, gc_content, n_count,
        selected, validation_status, validation_message, split_file_path, split_file_size, split_verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of records) {
      stmt.run([
        projectId,
        r.seqId,
        r.header,
        r.recordIndex,
        r.length,
        r.gcContent,
        r.nCount,
        r.selected ? 1 : 0,
        r.validationStatus,
        r.validationMessage,
        r.splitFilePath,
        r.splitFileSize,
        r.splitVerified ? 1 : 0,
      ]);
    }
    stmt.free();
    this.persist();
  }

  listChromosomes(projectId: string): ChromosomeRecord[] {
    return this.queryAll('SELECT * FROM chromosomes WHERE project_id = ? ORDER BY record_index ASC', [projectId]).map((r) => ({
      id: Number(r.id),
      projectId: String(r.project_id),
      seqId: String(r.seq_id),
      header: String(r.header),
      recordIndex: Number(r.record_index),
      length: Number(r.length),
      gcContent: r.gc_content !== null ? Number(r.gc_content) : null,
      nCount: Number(r.n_count ?? 0),
      selected: Boolean(r.selected),
      validationStatus: (r.validation_status as ChromosomeRecord['validationStatus']) || 'valid',
      validationMessage: r.validation_message ? String(r.validation_message) : null,
      splitFilePath: r.split_file_path ? String(r.split_file_path) : null,
      splitFileSize: r.split_file_size !== null ? Number(r.split_file_size) : null,
      splitVerified: Boolean(r.split_verified),
    }));
  }

  updateChromosomeSplitInfo(
    projectId: string,
    updates: Array<{ seqId: string; filePath: string; sizeBytes: number; verified: boolean }>
  ): void {
    const stmt = this.db.prepare(
      `UPDATE chromosomes SET split_file_path = ?, split_file_size = ?, split_verified = ? WHERE project_id = ? AND seq_id = ?`
    );
    for (const u of updates) {
      stmt.run([u.filePath, u.sizeBytes, u.verified ? 1 : 0, projectId, u.seqId]);
    }
    stmt.free();
    this.persist();
  }

  setChromosomeSelection(projectId: string, selectedSeqIds: string[]): void {
    this.execute('UPDATE chromosomes SET selected = 0 WHERE project_id = ?', [projectId], false);
    const stmt = this.db.prepare('UPDATE chromosomes SET selected = 1 WHERE project_id = ? AND seq_id = ?');
    for (const sid of selectedSeqIds) {
      stmt.run([projectId, sid]);
    }
    stmt.free();
    this.persist();
  }

  // ---- Genes ----
  replaceGenes(projectId: string, genes: Omit<GeneFeatureSummary, 'id' | 'projectId'>[]): void {
    this.db.run('BEGIN TRANSACTION');
    try {
      this.execute('DELETE FROM genes WHERE project_id = ?', [projectId], false);
      const stmt = this.db.prepare(
        `INSERT INTO genes (
          project_id, gene_id, gene_name, seq_id, source, start, end, strand, length,
          biotype, transcript_count, exon_count, cds_count, attributes_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const g of genes) {
        stmt.run([
          projectId,
          g.geneId,
          g.geneName,
          g.seqId,
          g.source,
          g.start,
          g.end,
          g.strand,
          g.length,
          g.biotype,
          g.transcriptCount,
          g.exonCount,
          g.cdsCount,
          g.attributesJson ?? '{}',
        ]);
      }
      stmt.free();
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.persist();
  }

  queryGenes(params: {
    projectId: string;
    search?: string;
    chromosome?: string;
    strand?: string;
    sortBy?: 'start' | 'length' | 'geneId' | 'geneName' | 'transcriptCount';
    sortDir?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): { items: GeneFeatureSummary[]; total: number } {
    const where: string[] = ['project_id = ?'];
    const args: SqlValue[] = [params.projectId];

    if (params.search && params.search.trim()) {
      const q = `%${params.search.trim()}%`;
      where.push('(gene_id LIKE ? OR gene_name LIKE ?)');
      args.push(q, q);
    }
    if (params.chromosome && params.chromosome !== 'ALL') {
      where.push('seq_id = ?');
      args.push(params.chromosome);
    }
    if (params.strand && params.strand !== 'ALL') {
      where.push('strand = ?');
      args.push(params.strand);
    }

    const whereSql = where.join(' AND ');
    const countRow = this.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM genes WHERE ${whereSql}`, args);
    const total = countRow ? Number(countRow.cnt) : 0;

    const colMap: Record<string, string> = {
      start: 'seq_id ASC, start',
      length: 'length',
      geneId: 'gene_id',
      geneName: 'gene_name',
      transcriptCount: 'transcript_count',
    };
    const sortCol = colMap[params.sortBy || 'start'] || 'seq_id ASC, start';
    const dir = params.sortDir === 'desc' ? 'DESC' : 'ASC';
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(200, Math.max(10, params.pageSize || 25));
    const offset = (page - 1) * pageSize;

    const rows = this.queryAll(
      `SELECT * FROM genes WHERE ${whereSql} ORDER BY ${sortCol} ${dir} LIMIT ? OFFSET ?`,
      [...args, pageSize, offset]
    );

    return {
      total,
      items: rows.map((r) => ({
        id: Number(r.id),
        projectId: String(r.project_id),
        geneId: String(r.gene_id),
        geneName: String(r.gene_name),
        seqId: String(r.seq_id),
        source: String(r.source ?? ''),
        start: Number(r.start),
        end: Number(r.end),
        strand: (r.strand as GeneFeatureSummary['strand']) || '.',
        length: Number(r.length),
        biotype: r.biotype ? String(r.biotype) : null,
        transcriptCount: Number(r.transcript_count ?? 0),
        exonCount: Number(r.exon_count ?? 0),
        cdsCount: Number(r.cds_count ?? 0),
        attributesJson: String(r.attributes_json ?? '{}'),
      })),
    };
  }

  // ---- Jobs ----
  upsertJob(job: ProcessingJob): void {
    this.execute(
      `INSERT INTO jobs (
        id, project_id, project_name, job_type, status, progress, progress_message,
        start_time, end_time, log_path, output_path, error_details, result_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        progress = excluded.progress,
        progress_message = excluded.progress_message,
        end_time = excluded.end_time,
        log_path = excluded.log_path,
        output_path = excluded.output_path,
        error_details = excluded.error_details,
        result_json = excluded.result_json`,
      [
        job.id,
        job.projectId,
        job.projectName,
        job.jobType,
        job.status,
        job.progress,
        job.progressMessage,
        job.startTime,
        job.endTime,
        job.logPath,
        job.outputPath,
        job.errorDetails,
        job.resultJson,
      ]
    );
  }

  listJobs(projectId?: string): ProcessingJob[] {
    const rows = projectId
      ? this.queryAll('SELECT * FROM jobs WHERE project_id = ? ORDER BY start_time DESC', [projectId])
      : this.queryAll('SELECT * FROM jobs ORDER BY start_time DESC LIMIT 200');
    return rows.map((r) => ({
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      projectName: r.project_name ? String(r.project_name) : null,
      jobType: r.job_type as ProcessingJob['jobType'],
      status: r.status as ProcessingJob['status'],
      progress: Number(r.progress ?? 0),
      progressMessage: r.progress_message ? String(r.progress_message) : null,
      startTime: String(r.start_time),
      endTime: r.end_time ? String(r.end_time) : null,
      logPath: r.log_path ? String(r.log_path) : null,
      outputPath: r.output_path ? String(r.output_path) : null,
      errorDetails: r.error_details ? String(r.error_details) : null,
      resultJson: r.result_json ? String(r.result_json) : null,
    }));
  }

  // ---- Extraction History ----
  private mapExtractionHistory(r: Record<string, unknown>): ExtractionHistoryItem {
    let genesByChromosome: ExtractionChromosomeGenes[] = [];
    try {
      const parsed = JSON.parse(String(r.genes_by_chromosome_json || '[]'));
      if (Array.isArray(parsed)) genesByChromosome = parsed;
    } catch {
      genesByChromosome = [];
    }
    return {
      id: String(r.id),
      jobId: String(r.job_id),
      projectId: String(r.project_id),
      projectName: String(r.project_name),
      assemblyVersion: String(r.assembly_version),
      label: r.label ? String(r.label) : null,
      sortOrder: Number(r.sort_order ?? 0),
      selectionMode: r.selection_mode as ExtractionHistoryItem['selectionMode'],
      extractTypes: JSON.parse(String(r.extract_types_json || '[]')),
      genesByChromosome,
      selectedGenesCount: Number(r.selected_genes_count ?? 0),
      extractedTranscriptsCount: Number(r.extracted_transcripts_count ?? 0),
      cdsCount: Number(r.cds_count ?? 0),
      successCount: Number(r.success_count ?? 0),
      failureCount: Number(r.failure_count ?? 0),
      outputDir: String(r.output_dir),
      geneFastaPath: r.gene_fasta_path ? String(r.gene_fasta_path) : null,
      transcriptFastaPath: r.transcript_fasta_path ? String(r.transcript_fasta_path) : null,
      cdsFastaPath: r.cds_fasta_path ? String(r.cds_fasta_path) : null,
      proteinFastaPath: r.protein_fasta_path ? String(r.protein_fasta_path) : null,
      annotationCsvPath: r.annotation_csv_path ? String(r.annotation_csv_path) : null,
      reportPath: r.report_path ? String(r.report_path) : null,
      zipArchivePath: r.zip_archive_path ? String(r.zip_archive_path) : null,
      durationMs: Number(r.duration_ms ?? 0),
      createdAt: String(r.created_at),
      warnings: JSON.parse(String(r.warnings_json || '[]')),
    };
  }

  getNextExtractionSortOrder(): number {
    const row = this.queryOne<{ minOrder: number | null }>(
      'SELECT MIN(sort_order) as minOrder FROM extraction_history'
    );
    return row && row.minOrder !== null && row.minOrder !== undefined
      ? Number(row.minOrder) - 1
      : 0;
  }

  insertExtractionHistory(item: ExtractionHistoryItem): void {
    this.execute(
      `INSERT INTO extraction_history (
        id, job_id, project_id, project_name, assembly_version, label, sort_order,
        selection_mode, extract_types_json, genes_by_chromosome_json,
        selected_genes_count, extracted_transcripts_count,
        cds_count, success_count, failure_count, output_dir,
        gene_fasta_path, transcript_fasta_path, cds_fasta_path, protein_fasta_path,
        annotation_csv_path, report_path, zip_archive_path, duration_ms, warnings_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.jobId,
        item.projectId,
        item.projectName,
        item.assemblyVersion,
        item.label,
        item.sortOrder,
        item.selectionMode,
        JSON.stringify(item.extractTypes),
        JSON.stringify(item.genesByChromosome ?? []),
        item.selectedGenesCount,
        item.extractedTranscriptsCount,
        item.cdsCount,
        item.successCount,
        item.failureCount,
        item.outputDir,
        item.geneFastaPath,
        item.transcriptFastaPath,
        item.cdsFastaPath,
        item.proteinFastaPath,
        item.annotationCsvPath,
        item.reportPath,
        item.zipArchivePath,
        item.durationMs,
        JSON.stringify(item.warnings),
        item.createdAt,
      ]
    );
  }

  updateExtractionZip(id: string, zipPath: string): void {
    this.execute('UPDATE extraction_history SET zip_archive_path = ? WHERE id = ?', [zipPath, id]);
  }

  getExtractionHistoryItem(id: string): ExtractionHistoryItem | null {
    const row = this.queryOne('SELECT * FROM extraction_history WHERE id = ?', [id]);
    return row ? this.mapExtractionHistory(row) : null;
  }

  updateExtractionHistory(
    id: string,
    patch: {
      label?: string | null;
      sortOrder?: number;
      genesByChromosome?: ExtractionChromosomeGenes[];
    }
  ): ExtractionHistoryItem | null {
    const existing = this.getExtractionHistoryItem(id);
    if (!existing) return null;
    const nextLabel = patch.label !== undefined ? patch.label : existing.label;
    const nextOrder = patch.sortOrder !== undefined ? patch.sortOrder : existing.sortOrder;
    const nextGenes =
      patch.genesByChromosome !== undefined ? patch.genesByChromosome : existing.genesByChromosome;

    this.execute(
      `UPDATE extraction_history
       SET label = ?, sort_order = ?, genes_by_chromosome_json = ?
       WHERE id = ?`,
      [nextLabel, nextOrder, JSON.stringify(nextGenes), id]
    );
    return {
      ...existing,
      label: nextLabel,
      sortOrder: nextOrder,
      genesByChromosome: nextGenes,
    };
  }

  reorderExtractionHistory(orderedIds: string[]): void {
    this.db.run('BEGIN TRANSACTION');
    try {
      const stmt = this.db.prepare('UPDATE extraction_history SET sort_order = ? WHERE id = ?');
      orderedIds.forEach((id, idx) => {
        stmt.run([idx, id]);
      });
      stmt.free();
      this.db.run('COMMIT');
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
    this.persist();
  }

  deleteExtractionHistory(id: string): ExtractionHistoryItem | null {
    const existing = this.getExtractionHistoryItem(id);
    if (!existing) return null;
    this.execute('DELETE FROM extraction_history WHERE id = ?', [id]);
    return existing;
  }

  listExtractionHistory(projectId?: string): ExtractionHistoryItem[] {
    const rows = projectId
      ? this.queryAll(
          'SELECT * FROM extraction_history WHERE project_id = ? ORDER BY sort_order ASC, created_at DESC',
          [projectId]
        )
      : this.queryAll('SELECT * FROM extraction_history ORDER BY sort_order ASC, created_at DESC LIMIT 200');
    return rows.map((r) => this.mapExtractionHistory(r));
  }

  // ---- Cloud Backups ----
  insertCloudBackup(rec: CloudBackupRecord): void {
    this.execute(
      `INSERT INTO cloud_backups (
        id, project_id, project_name, provider, included_scopes_json,
        file_count, total_bytes, status, remote_location, conflict_detected, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        rec.id,
        rec.projectId,
        rec.projectName,
        rec.provider,
        JSON.stringify(rec.includedScopes),
        rec.fileCount,
        rec.totalBytes,
        rec.status,
        rec.remoteLocation,
        rec.conflictDetected ? 1 : 0,
        rec.errorMessage,
        rec.createdAt,
      ]
    );
  }

  listCloudBackups(projectId?: string): CloudBackupRecord[] {
    const rows = projectId
      ? this.queryAll('SELECT * FROM cloud_backups WHERE project_id = ? ORDER BY created_at DESC', [projectId])
      : this.queryAll('SELECT * FROM cloud_backups ORDER BY created_at DESC LIMIT 200');
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      projectName: String(r.project_name),
      provider: r.provider as CloudBackupRecord['provider'],
      includedScopes: JSON.parse(String(r.included_scopes_json || '[]')),
      fileCount: Number(r.file_count ?? 0),
      totalBytes: Number(r.total_bytes ?? 0),
      status: r.status as CloudBackupRecord['status'],
      remoteLocation: String(r.remote_location),
      conflictDetected: Boolean(r.conflict_detected),
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
    }));
  }

  // ---- Dashboard Aggregates (Strictly computed from actual DB records) ----
  getDashboardStats() {
    const pCount = this.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM projects')?.c ?? 0;
    const fCount =
      this.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM projects WHERE reference_fasta_path IS NOT NULL')?.c ?? 0;
    const chrCount = this.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM chromosomes')?.c ?? 0;
    const geneCount = this.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM genes')?.c ?? 0;
    const txCount =
      this.queryOne<{ c: number }>('SELECT COALESCE(SUM(transcript_count), 0) as c FROM genes')?.c ?? 0;
    const extCount =
      this.queryOne<{ c: number }>('SELECT COALESCE(SUM(success_count), 0) as c FROM extraction_history')?.c ?? 0;
    const jobCount =
      this.queryOne<{ c: number }>("SELECT COUNT(*) as c FROM jobs WHERE status = 'completed'")?.c ?? 0;
    const storageBytes =
      (this.queryOne<{ s: number }>('SELECT COALESCE(SUM(reference_fasta_size), 0) as s FROM projects')?.s ?? 0) +
      (this.queryOne<{ s: number }>('SELECT COALESCE(SUM(gff3_size), 0) as s FROM projects')?.s ?? 0) +
      (this.queryOne<{ s: number }>('SELECT COALESCE(SUM(split_file_size), 0) as s FROM chromosomes')?.s ?? 0);

    return {
      totalProjects: Number(pCount),
      totalFastaFiles: Number(fCount),
      totalChromosomes: Number(chrCount),
      totalAnnotatedGenes: Number(geneCount),
      totalTranscripts: Number(txCount),
      totalExtractedSequences: Number(extCount),
      totalCompletedJobs: Number(jobCount),
      totalStorageBytes: Number(storageBytes),
    };
  }

  // ---- Saved Gene Structures ----
  private mapSavedStructure(r: Record<string, unknown>): SavedGeneStructure {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      geneId: String(r.gene_id),
      geneName: String(r.gene_name),
      chromosome: String(r.chromosome),
      strand: String(r.strand),
      geneStart: Number(r.gene_start),
      geneEnd: Number(r.gene_end),
      transcriptCount: Number(r.transcript_count ?? 0),
      label: String(r.label),
      note: String(r.note ?? ''),
      detailJson: JSON.parse(String(r.detail_json || 'null')) as GeneHierarchyDetail,
      svgSnapshot: String(r.svg_snapshot ?? ''),
      savedAt: String(r.saved_at),
    };
  }

  listSavedStructures(projectId?: string): SavedGeneStructure[] {
    const rows = projectId
      ? this.queryAll(
          'SELECT * FROM saved_gene_structures WHERE project_id = ? ORDER BY saved_at DESC',
          [projectId]
        )
      : this.queryAll('SELECT * FROM saved_gene_structures ORDER BY saved_at DESC LIMIT 500');
    return rows.map((r) => this.mapSavedStructure(r));
  }

  insertSavedStructure(item: SavedGeneStructure): void {
    this.execute(
      `INSERT INTO saved_gene_structures
         (id, project_id, gene_id, gene_name, chromosome, strand, gene_start, gene_end,
          transcript_count, label, note, detail_json, svg_snapshot, saved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.projectId,
        item.geneId,
        item.geneName,
        item.chromosome,
        item.strand,
        item.geneStart,
        item.geneEnd,
        item.transcriptCount,
        item.label,
        item.note,
        JSON.stringify(item.detailJson),
        item.svgSnapshot,
        item.savedAt,
      ]
    );
  }

  updateSavedStructure(id: string, patch: { label?: string; note?: string }): SavedGeneStructure | null {
    if (patch.label !== undefined) {
      this.execute(
        'UPDATE saved_gene_structures SET label = ? WHERE id = ?',
        [patch.label, id],
        false
      );
    }
    if (patch.note !== undefined) {
      this.execute(
        'UPDATE saved_gene_structures SET note = ? WHERE id = ?',
        [patch.note, id],
        false
      );
    }
    this.persist();
    const row = this.queryOne('SELECT * FROM saved_gene_structures WHERE id = ?', [id]);
    return row ? this.mapSavedStructure(row) : null;
  }

  deleteSavedStructure(id: string): boolean {
    const existing = this.queryOne('SELECT id FROM saved_gene_structures WHERE id = ?', [id]);
    if (!existing) return false;
    this.execute('DELETE FROM saved_gene_structures WHERE id = ?', [id]);
    return true;
  }
}

