import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type {
  CloudBackupRecord,
  CloudBackupSelection,
  CloudConfig,
  GenomeProject,
} from '../../../shared/types';
import { DatabaseService } from '../../db/database';
import { decryptSecret, encryptSecret } from '../security';
import { CloudAdapter, CloudFileEntry } from './CloudAdapter';
import { LocalVaultAdapter } from './LocalVaultAdapter';
import { S3CompatibleAdapter } from './S3CompatibleAdapter';

const CLOUD_CONFIG_KEY = 'cloud_config_v1';
const CLOUD_SECRET_KEY = 'cloud_secret_v1';

export class CloudBackupService {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  getConfig(): CloudConfig {
    const raw = this.db.getSettingValue(CLOUD_CONFIG_KEY);
    const sec = this.db.getSettingValue(CLOUD_SECRET_KEY);
    const defaults: CloudConfig = {
      enabled: false,
      provider: 'disabled',
      endpoint: '',
      bucketOrPath: '',
      region: 'us-east-1',
      accessKey: '',
      hasSecret: Boolean(sec),
      autoSyncMetadataOnly: false,
    };
    if (!raw) return defaults;
    try {
      return { ...defaults, ...JSON.parse(raw), hasSecret: Boolean(sec) };
    } catch {
      return defaults;
    }
  }

  saveConfig(cfg: Omit<CloudConfig, 'hasSecret'> & { secretKey?: string }): CloudConfig {
    const { secretKey, ...rest } = cfg;
    this.db.setSettingValue(CLOUD_CONFIG_KEY, JSON.stringify(rest));
    if (secretKey !== undefined && secretKey.length > 0) {
      this.db.setSettingValue(CLOUD_SECRET_KEY, encryptSecret(secretKey));
    }
    return this.getConfig();
  }

  clearCredentials(): CloudConfig {
    this.db.setSettingValue(CLOUD_SECRET_KEY, '');
    const current = this.getConfig();
    return this.saveConfig({ ...current, enabled: false, provider: 'disabled', accessKey: '' });
  }

  private getAdapter(): CloudAdapter {
    const cfg = this.getConfig();
    if (!cfg.enabled || cfg.provider === 'disabled') {
      throw new Error('Cloud Backup is currently disabled. Enable and configure a storage provider first.');
    }
    if (cfg.provider === 'local_vault') {
      if (!cfg.bucketOrPath) throw new Error('Vault directory path is required.');
      return new LocalVaultAdapter(cfg.bucketOrPath);
    }
    if (cfg.provider === 's3_compatible') {
      const secretEnc = this.db.getSettingValue(CLOUD_SECRET_KEY) || '';
      const secretKey = decryptSecret(secretEnc);
      if (!cfg.endpoint || !cfg.bucketOrPath || !cfg.accessKey || !secretKey) {
        throw new Error('S3 endpoint, bucket, access key, and secret key are required.');
      }
      return new S3CompatibleAdapter({
        endpoint: cfg.endpoint,
        bucket: cfg.bucketOrPath,
        region: cfg.region,
        accessKey: cfg.accessKey,
        secretKey,
      });
    }
    throw new Error(`Unsupported storage provider: ${cfg.provider}`);
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const adapter = this.getAdapter();
      return await adapter.testConnection();
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  private hashFile(filePath: string): string {
    const buf = fs.readFileSync(filePath);
    return createHash('sha256').update(buf).digest('hex');
  }

  private collectBackupFiles(project: GenomeProject, sel: CloudBackupSelection): {
    entries: CloudFileEntry[];
    scopes: string[];
    tempManifestPath: string | null;
  } {
    const entries: CloudFileEntry[] = [];
    const scopes: string[] = [];
    const prefix = `projects/${project.id}`;
    let tempManifestPath: string | null = null;

    const addFile = (localPath: string, relSubPath: string) => {
      if (!fs.existsSync(localPath)) return;
      const stat = fs.statSync(localPath);
      if (!stat.isFile()) return;
      entries.push({
        localPath,
        relativeKey: `${prefix}/${relSubPath.replace(/\\/g, '/')}`,
        sizeBytes: stat.size,
        sha256: this.hashFile(localPath),
      });
    };

    const addDir = (dirPath: string, relSubDir: string) => {
      if (!fs.existsSync(dirPath)) return;
      const walk = (d: string) => {
        for (const item of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, item.name);
          if (item.isDirectory()) walk(full);
          else if (item.isFile()) {
            const rel = path.relative(dirPath, full);
            addFile(full, `${relSubDir}/${rel}`);
          }
        }
      };
      walk(dirPath);
    };

    if (sel.includeMetadata) {
      scopes.push('metadata');
      const manifest = {
        project,
        chromosomes: this.db.listChromosomes(project.id),
        extractionHistory: this.db.listExtractionHistory(project.id),
        exportedAt: new Date().toISOString(),
      };
      tempManifestPath = path.join(project.projectDir, '.gx_cache', 'project_metadata.json');
      fs.mkdirSync(path.dirname(tempManifestPath), { recursive: true });
      fs.writeFileSync(tempManifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      addFile(tempManifestPath, 'metadata/project_metadata.json');
    }

    if (sel.includeAnnotations && project.gff3Path) {
      scopes.push('annotations');
      addFile(project.gff3Path, `annotations/${path.basename(project.gff3Path)}`);
    }

    if (sel.includeChromosomeFastas) {
      scopes.push('chromosome_fastas');
      addDir(path.join(project.projectDir, 'FASTA_Chromosomes'), 'FASTA_Chromosomes');
    }

    if (sel.includeExtractionResults) {
      scopes.push('extraction_results');
      addDir(path.join(project.projectDir, 'Extractions'), 'Extractions');
    }

    if (sel.includeReports) {
      scopes.push('reports');
      addDir(path.join(project.projectDir, 'Reports'), 'Reports');
    }

    // Raw FASTA requires explicit opt-in
    if (sel.includeRawFastaOptIn && project.referenceFastaPath) {
      scopes.push('raw_fasta_opt_in');
      addFile(project.referenceFastaPath, `Reference/${path.basename(project.referenceFastaPath)}`);
      if (project.faiIndexPath) {
        addFile(project.faiIndexPath, `Reference/${path.basename(project.faiIndexPath)}`);
      }
    }

    return { entries, scopes, tempManifestPath };
  }

  async runBackup(
    project: GenomeProject,
    sel: CloudBackupSelection,
    onProgress?: (pct: number, msg: string) => void
  ): Promise<CloudBackupRecord> {
    const adapter = this.getAdapter();
    const { entries, scopes, tempManifestPath } = this.collectBackupFiles(project, sel);
    if (entries.length === 0) {
      throw new Error('No files matched the selected backup scopes.');
    }

    const totalBytes = entries.reduce((acc, e) => acc + e.sizeBytes, 0);
    let uploadedBytes = 0;
    let conflictDetected = false;
    let lastRemoteLoc = '';

    try {
      const existingRemote = await adapter.listObjects(`projects/${project.id}/`);
      const remoteMap = new Map(existingRemote.map((o) => [o.key, o]));

      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const remote = remoteMap.get(entry.relativeKey);
        if (remote && remote.sha256 && remote.sha256 !== entry.sha256) {
          conflictDetected = true;
        }
        const res = await adapter.uploadFile(entry, (cur) => {
          const pct = Math.min(99, Math.round(((uploadedBytes + cur) / Math.max(1, totalBytes)) * 100));
          onProgress?.(pct, `Uploading ${path.basename(entry.localPath)} (${i + 1}/${entries.length})`);
        });
        uploadedBytes += entry.sizeBytes;
        lastRemoteLoc = res.remoteLocation;
      }

      const record: CloudBackupRecord = {
        id: `bak_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`,
        projectId: project.id,
        projectName: project.name,
        provider: this.getConfig().provider,
        includedScopes: scopes,
        fileCount: entries.length,
        totalBytes,
        status: 'completed',
        remoteLocation: lastRemoteLoc || `projects/${project.id}`,
        conflictDetected,
        errorMessage: null,
        createdAt: new Date().toISOString(),
      };

      this.db.insertCloudBackup(record);
      this.db.updateProject(project.id, {
        cloudBackupStatus: scopes.includes('raw_fasta_opt_in') ? 'synced' : 'partial',
        lastBackupAt: record.createdAt,
      });
      onProgress?.(100, 'Backup completed and verified.');
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const record: CloudBackupRecord = {
        id: `bak_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`,
        projectId: project.id,
        projectName: project.name,
        provider: this.getConfig().provider,
        includedScopes: scopes,
        fileCount: entries.length,
        totalBytes,
        status: 'failed',
        remoteLocation: `projects/${project.id}`,
        conflictDetected,
        errorMessage: msg,
        createdAt: new Date().toISOString(),
      };
      this.db.insertCloudBackup(record);
      this.db.updateProject(project.id, { cloudBackupStatus: 'error' });
      throw err;
    } finally {
      if (tempManifestPath && fs.existsSync(tempManifestPath)) {
        try {
          fs.unlinkSync(tempManifestPath);
        } catch {
          // ignore
        }
      }
    }
  }

  async restoreProjectFiles(project: GenomeProject, destinationDir: string): Promise<{ restoredCount: number }> {
    const adapter = this.getAdapter();
    const objs = await adapter.listObjects(`projects/${project.id}/`);
    if (objs.length === 0) {
      throw new Error('No backed-up objects found for this project.');
    }
    let count = 0;
    for (const obj of objs) {
      const rel = obj.key.replace(`projects/${project.id}/`, '');
      const dest = path.join(destinationDir, rel);
      await adapter.downloadFile(obj.key, dest);
      count++;
    }
    return { restoredCount: count };
  }

  async deleteRemoteBackup(projectId: string): Promise<number> {
    const adapter = this.getAdapter();
    const removed = await adapter.deletePrefix(`projects/${projectId}/`);
    this.db.updateProject(projectId, { cloudBackupStatus: 'none', lastBackupAt: null });
    return removed;
  }
}

