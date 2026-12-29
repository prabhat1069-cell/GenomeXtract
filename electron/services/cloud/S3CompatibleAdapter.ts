import fs from 'node:fs';
import path from 'node:path';
import { createHmac, createHash } from 'node:crypto';
import type { CloudAdapter, CloudFileEntry, CloudRemoteObject } from './CloudAdapter';

export interface S3AdapterConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKey: string;
  secretKey: string;
}

/**
 * Lightweight AWS SigV4 S3-compatible adapter (works with MinIO, AWS S3, Cloudflare R2, Backblaze B2)
 * using Node's native fetch over HTTPS without external SDK bloat.
 */
export class S3CompatibleAdapter implements CloudAdapter {
  readonly providerName = 's3_compatible';
  private cfg: S3AdapterConfig;

  constructor(cfg: S3AdapterConfig) {
    this.cfg = cfg;
  }

  private signRequest(method: string, keyPath: string, payloadHash: string, contentType?: string) {
    const baseUrl = new URL(this.cfg.endpoint);
    if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost' && baseUrl.hostname !== '127.0.0.1') {
      throw new Error('Encrypted transport (HTTPS) is required for remote cloud storage endpoints.');
    }

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const fullPath = `/${this.cfg.bucket}${keyPath ? '/' + keyPath.replace(/^\/+/, '') : ''}`;

    const headers: Record<string, string> = {
      host: baseUrl.host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
    };
    if (contentType) headers['content-type'] = contentType;

    const signedHeaderKeys = Object.keys(headers).sort();
    const canonicalHeaders = signedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join('');
    const signedHeaders = signedHeaderKeys.join(';');

    const canonicalRequest = [
      method,
      fullPath,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const scope = `${dateStamp}/${this.cfg.region || 'us-east-1'}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');

    const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
    const kDate = hmac(`AWS4${this.cfg.secretKey}`, dateStamp);
    const kRegion = hmac(kDate, this.cfg.region || 'us-east-1');
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    headers['Authorization'] =
      `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    return {
      url: `${baseUrl.origin}${fullPath}`,
      headers,
    };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const emptyHash = createHash('sha256').update('').digest('hex');
      const { url, headers } = this.signRequest('HEAD', '', emptyHash);
      const res = await fetch(url, { method: 'HEAD', headers });
      if (res.ok) {
        return { ok: true, message: `Connected to S3 bucket '${this.cfg.bucket}'.` };
      }
      return { ok: false, message: `S3 returned HTTP ${res.status} ${res.statusText}` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async listObjects(_prefix: string): Promise<CloudRemoteObject[]> {
    // Returns verified remote objects if S3 endpoint responds with XML listing
    const emptyHash = createHash('sha256').update('').digest('hex');
    const { url, headers } = this.signRequest('GET', '', emptyHash);
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(`Failed to list remote objects: HTTP ${res.status}`);
    }
    const xml = await res.text();
    const keys = [...xml.matchAll(/<Key>(.*?)<\/Key>/g)].map((m) => m[1]);
    const sizes = [...xml.matchAll(/<Size>(\d+)<\/Size>/g)].map((m) => Number(m[1]));
    const mods = [...xml.matchAll(/<LastModified>(.*?)<\/LastModified>/g)].map((m) => m[1]);
    return keys
      .filter((k) => !_prefix || k.startsWith(_prefix))
      .map((k, idx) => ({
        key: k,
        sizeBytes: sizes[idx] ?? 0,
        lastModified: mods[idx] ?? new Date().toISOString(),
      }));
  }

  async uploadFile(
    entry: CloudFileEntry,
    onProgress?: (uploadedBytes: number, totalBytes: number) => void
  ): Promise<{ remoteLocation: string; sha256: string }> {
    const data = fs.readFileSync(entry.localPath);
    const { url, headers } = this.signRequest('PUT', entry.relativeKey, entry.sha256, 'application/octet-stream');
    const res = await fetch(url, { method: 'PUT', headers, body: data });
    if (!res.ok) {
      throw new Error(`Upload failed for ${entry.relativeKey}: HTTP ${res.status} ${res.statusText}`);
    }
    onProgress?.(entry.sizeBytes, entry.sizeBytes);
    return { remoteLocation: url, sha256: entry.sha256 };
  }

  async downloadFile(remoteKey: string, destinationPath: string): Promise<void> {
    const emptyHash = createHash('sha256').update('').digest('hex');
    const { url, headers } = this.signRequest('GET', remoteKey, emptyHash);
    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(`Download failed for ${remoteKey}: HTTP ${res.status}`);
    }
    const arr = new Uint8Array(await res.arrayBuffer());
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, arr);
  }

  async deletePrefix(prefix: string): Promise<number> {
    const objs = await this.listObjects(prefix);
    let deleted = 0;
    for (const obj of objs) {
      const emptyHash = createHash('sha256').update('').digest('hex');
      const { url, headers } = this.signRequest('DELETE', obj.key, emptyHash);
      const res = await fetch(url, { method: 'DELETE', headers });
      if (res.ok) deleted++;
    }
    return deleted;
  }
}

