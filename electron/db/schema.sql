-- GenomeXtract Desktop SQLite Schema
-- Stores project metadata, chromosome records, GFF3 feature summaries,
-- job history, extraction history, runtime config, and cloud backup metadata.
-- Large genomic FASTA/GFF3 files remain on the filesystem.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  organism TEXT NOT NULL,
  species TEXT NOT NULL,
  assembly_version TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  project_dir TEXT NOT NULL,
  reference_fasta_path TEXT,
  reference_fasta_size INTEGER,
  reference_fasta_compressed INTEGER NOT NULL DEFAULT 0,
  fai_index_path TEXT,
  fai_valid INTEGER NOT NULL DEFAULT 0,
  gff3_path TEXT,
  gff3_size INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  cloud_backup_status TEXT NOT NULL DEFAULT 'none',
  last_backup_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chromosomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  seq_id TEXT NOT NULL,
  header TEXT NOT NULL,
  record_index INTEGER NOT NULL,
  length INTEGER NOT NULL,
  gc_content REAL,
  n_count INTEGER NOT NULL DEFAULT 0,
  selected INTEGER NOT NULL DEFAULT 1,
  validation_status TEXT NOT NULL DEFAULT 'valid',
  validation_message TEXT,
  split_file_path TEXT,
  split_file_size INTEGER,
  split_verified INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chromosomes_project ON chromosomes(project_id);
CREATE INDEX IF NOT EXISTS idx_chromosomes_seqid ON chromosomes(project_id, seq_id);

CREATE TABLE IF NOT EXISTS genes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  gene_id TEXT NOT NULL,
  gene_name TEXT NOT NULL,
  seq_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  strand TEXT NOT NULL DEFAULT '.',
  length INTEGER NOT NULL,
  biotype TEXT,
  transcript_count INTEGER NOT NULL DEFAULT 0,
  exon_count INTEGER NOT NULL DEFAULT 0,
  cds_count INTEGER NOT NULL DEFAULT 0,
  attributes_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_genes_project ON genes(project_id);
CREATE INDEX IF NOT EXISTS idx_genes_seqid ON genes(project_id, seq_id, start, end);
CREATE INDEX IF NOT EXISTS idx_genes_geneid ON genes(project_id, gene_id);
CREATE INDEX IF NOT EXISTS idx_genes_name ON genes(project_id, gene_name);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  project_name TEXT,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  progress_message TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT,
  log_path TEXT,
  output_path TEXT,
  error_details TEXT,
  result_json TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

CREATE TABLE IF NOT EXISTS extraction_history (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_name TEXT NOT NULL,
  assembly_version TEXT NOT NULL,
  label TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  selection_mode TEXT NOT NULL,
  extract_types_json TEXT NOT NULL,
  genes_by_chromosome_json TEXT NOT NULL DEFAULT '[]',
  selected_genes_count INTEGER NOT NULL DEFAULT 0,
  extracted_transcripts_count INTEGER NOT NULL DEFAULT 0,
  cds_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failure_count INTEGER NOT NULL DEFAULT 0,
  output_dir TEXT NOT NULL,
  gene_fasta_path TEXT,
  transcript_fasta_path TEXT,
  cds_fasta_path TEXT,
  protein_fasta_path TEXT,
  annotation_csv_path TEXT,
  report_path TEXT,
  zip_archive_path TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_extraction_project ON extraction_history(project_id);

CREATE TABLE IF NOT EXISTS project_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  file_role TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum TEXT,
  validation_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

-- Saved gene structure snapshots (from Gene Structure Viewer)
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
);

CREATE INDEX IF NOT EXISTS idx_saved_structures_project ON saved_gene_structures(project_id, saved_at DESC);

CREATE TABLE IF NOT EXISTS cloud_backups (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  project_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  included_scopes_json TEXT NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  remote_location TEXT NOT NULL,
  conflict_detected INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

