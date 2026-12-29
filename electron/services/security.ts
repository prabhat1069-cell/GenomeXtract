import path from 'node:path';
import fs from 'node:fs';
import { safeStorage } from 'electron';

const ALLOWED_FASTA_EXTENSIONS = new Set(['.fa', '.fasta', '.fna']);

export function validateExistingFilePath(filePath: string): string {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('File path must be a non-empty string.');
  }
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File does not exist: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`Path is not a regular file: ${resolved}`);
  }
  return resolved;
}

export function validateFastaPath(filePath: string): string {
  const resolved = validateExistingFilePath(filePath);
  const lower = resolved.toLowerCase();
  const isValid =
    lower.endsWith('.fa') ||
    lower.endsWith('.fasta') ||
    lower.endsWith('.fna') ||
    lower.endsWith('.fa.gz') ||
    lower.endsWith('.fasta.gz') ||
    lower.endsWith('.fna.gz');
  if (!isValid) {
    throw new Error('Unsupported FASTA format. Allowed: .fa, .fasta, .fna, .fa.gz, .fasta.gz');
  }
  return resolved;
}

export function validateGff3Path(filePath: string): string {
  const resolved = validateExistingFilePath(filePath);
  const lower = resolved.toLowerCase();
  const isValid =
    lower.endsWith('.gff3') ||
    lower.endsWith('.gff') ||
    lower.endsWith('.gff3.gz') ||
    lower.endsWith('.gff.gz');
  if (!isValid) {
    throw new Error('Unsupported annotation format. Allowed: .gff3, .gff');
  }
  return resolved;
}

export function validateDirectoryPath(dirPath: string): string {
  if (!dirPath || typeof dirPath !== 'string') {
    throw new Error('Directory path must be a non-empty string.');
  }
  const resolved = path.resolve(dirPath);
  if (resolved.includes('\0')) {
    throw new Error('Invalid characters in directory path.');
  }
  return resolved;
}

export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Genome_Project';
}

export function assertPathInsideRoot(targetPath: string, rootPath: string): string {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(rootPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security check failed: path escapes allowed root (${resolvedRoot}).`);
  }
  return resolvedTarget;
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  if (safeStorage && safeStorage.isEncryptionAvailable()) {
    return safeStorage.encryptString(plaintext).toString('base64');
  }
  return Buffer.from(plaintext, 'utf8').toString('base64');
}

export function decryptSecret(encoded: string): string {
  if (!encoded) return '';
  const buf = Buffer.from(encoded, 'base64');
  if (safeStorage && safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(buf);
  }
  return buf.toString('utf8');
}

