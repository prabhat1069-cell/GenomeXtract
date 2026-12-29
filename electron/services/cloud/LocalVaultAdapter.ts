import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { CloudAdapter, CloudFileEntry, CloudRemoteObject } from './CloudAdapter';

/**
 * LocalVaultAdapter implements the CloudAdapter interface against a user-configured
 * external/network/NAS/OneDrive-synced vault directory for offline-capable verifiable backups.
 */
export class LocalVaultAdapter implements CloudAdapter {
  readonly providerName = 'local_vault';
  private vaultRoot: string;

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot);
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      fs.mkdirSync(this.vaultRoot, { recursive: true });
      const probe = path.join(this.vaultRoot, '.gx_probe');
      fs.writeFileSync(probe, 'ok', 'utf8');
      fs.unlinkSync(probe);
      return { ok: true, message: `Connected to backup vault: ${this.vaultRoot}` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async listObjects(prefix: string): Promise<CloudRemoteObject[]> {
    const targetDir = path.join(this.vaultRoot, prefix);
    if (!fs.existsSync(targetDir)) return [];

    const out: CloudRemoteObject[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const stat = fs.statSync(full);
          const rel = path.relative(this.vaultRoot, full).replace(/\\/g, '/');
          const buf = fs.readFileSync(full);
          const sha256 = createHash('sha256').update(buf).digest('hex');
          out.push({
            key: rel,
            sizeBytes: stat.size,
            sha256,
            lastModified: stat.mtime.toISOString(),
          });
        }
      }
    };
    walk(targetDir);
    return out;
  }

  async uploadFile(
    entry: CloudFileEntry,
    onProgress?: (uploadedBytes: number, totalBytes: number) => void
  ): Promise<{ remoteLocation: string; sha256: string }> {
    const dest = path.join(this.vaultRoot, entry.relativeKey);
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    await new Promise<void>((resolve, reject) => {
      const rs = fs.createReadStream(entry.localPath);
      const ws = fs.createWriteStream(dest);
      let transferred = 0;
      rs.on('data', (chunk: Buffer | string) => {
        transferred += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        onProgress?.(transferred, entry.sizeBytes);
      });
      rs.on('error', reject);
      ws.on('error', reject);
      ws.on('finish', () => resolve());
      rs.pipe(ws);
    });

    return { remoteLocation: dest, sha256: entry.sha256 };
  }

  async downloadFile(remoteKey: string, destinationPath: string): Promise<void> {
    const src = path.join(this.vaultRoot, remoteKey);
    if (!fs.existsSync(src)) {
      throw new Error(`Backup object not found: ${remoteKey}`);
    }
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.copyFileSync(src, destinationPath);
  }

  async deletePrefix(prefix: string): Promise<number> {
    const target = path.join(this.vaultRoot, prefix);
    if (!fs.existsSync(target)) return 0;
    const objects = await this.listObjects(prefix);
    fs.rmSync(target, { recursive: true, force: true });
    return objects.length;
  }
}

