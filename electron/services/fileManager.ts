import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import type { ExtractionChromosomeGenes, GenomeProject } from '../../shared/types';
import { sanitizeFolderName } from './security';

export function ensureProjectDirectoryTree(baseDir: string, projectName: string): {
  projectDir: string;
  referenceDir: string;
  chromosomesDir: string;
  reportsDir: string;
  extractionsDir: string;
  cacheDir: string;
  logsDir: string;
} {
  const safeName = sanitizeFolderName(projectName);
  let candidate = path.join(baseDir, safeName);
  if (fs.existsSync(candidate)) {
    candidate = path.join(baseDir, `${safeName}_${Date.now().toString(36)}`);
  }
  const subdirs = {
    projectDir: candidate,
    referenceDir: path.join(candidate, 'Reference'),
    chromosomesDir: path.join(candidate, 'FASTA_Chromosomes'),
    reportsDir: path.join(candidate, 'Reports'),
    extractionsDir: path.join(candidate, 'Extractions'),
    cacheDir: path.join(candidate, '.gx_cache'),
    logsDir: path.join(candidate, 'Logs'),
  };
  for (const dir of Object.values(subdirs)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return subdirs;
}

export function getProjectSubdirs(project: GenomeProject) {
  return {
    projectDir: project.projectDir,
    referenceDir: path.join(project.projectDir, 'Reference'),
    chromosomesDir: path.join(project.projectDir, 'FASTA_Chromosomes'),
    reportsDir: path.join(project.projectDir, 'Reports'),
    extractionsDir: path.join(project.projectDir, 'Extractions'),
    cacheDir: path.join(project.projectDir, '.gx_cache'),
    logsDir: path.join(project.projectDir, 'Logs'),
  };
}

export async function createZipArchive(
  entries: Array<{ sourcePath: string; archiveName: string }>,
  zipOutputPath: string
): Promise<{ zipPath: string; sizeBytes: number; fileCount: number }> {
  fs.mkdirSync(path.dirname(zipOutputPath), { recursive: true });

  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipOutputPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    let count = 0;
    output.on('close', () => {
      const stat = fs.statSync(zipOutputPath);
      resolve({
        zipPath: zipOutputPath,
        sizeBytes: stat.size,
        fileCount: count,
      });
    });

    archive.on('error', (err) => reject(err));
    archive.pipe(output);

    for (const item of entries) {
      if (fs.existsSync(item.sourcePath)) {
        const stat = fs.statSync(item.sourcePath);
        if (stat.isFile()) {
          archive.file(item.sourcePath, { name: item.archiveName });
          count++;
        } else if (stat.isDirectory()) {
          archive.directory(item.sourcePath, item.archiveName);
          count++;
        }
      }
    }

    archive.finalize();
  });
}

export function readFilePreview(filePath: string, maxBytes = 128 * 1024): {
  content: string;
  truncated: boolean;
  totalBytes: number;
} {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  const bytesToRead = Math.min(stat.size, maxBytes);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(bytesToRead);
    fs.readSync(fd, buffer, 0, bytesToRead, 0);
    return {
      content: buffer.toString('utf8'),
      truncated: stat.size > maxBytes,
      totalBytes: stat.size,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function cleanupTempDirectory(tempDir: string): number {
  if (!fs.existsSync(tempDir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(tempDir)) {
    const full = path.join(tempDir, entry);
    try {
      fs.rmSync(full, { recursive: true, force: true });
      removed++;
    } catch {
      // Ignore locked temp files
    }
  }
  return removed;
}

function splitCsvRow(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

export function parseGenesByChromosomeFromCsv(
  csvPath: string,
  maxPerChr = 200
): ExtractionChromosomeGenes[] {
  if (!csvPath || !fs.existsSync(csvPath)) return [];
  try {
    const raw = fs.readFileSync(csvPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length <= 1) return [];

    const header = splitCsvRow(lines[0]).map((h) => h.trim().toLowerCase());
    const idxFeatureId = header.indexOf('feature_id');
    const idxFeatureName = header.indexOf('feature_name');
    const idxGeneId = header.indexOf('gene_id');
    const idxType = header.indexOf('type');
    const idxSeqId = header.indexOf('seqid');
    if (idxSeqId < 0) return [];

    const byChr = new Map<string, Map<string, string>>();
    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvRow(lines[i]);
      const seqId = (cols[idxSeqId] || '').trim();
      if (!seqId) continue;

      const rowType = idxType >= 0 ? (cols[idxType] || '').trim().toLowerCase() : '';
      const rawGeneId = idxGeneId >= 0 ? (cols[idxGeneId] || '').trim() : '';
      const rawFeatId = idxFeatureId >= 0 ? (cols[idxFeatureId] || '').trim() : '';
      const rawFeatName = idxFeatureName >= 0 ? (cols[idxFeatureName] || '').trim() : '';

      const geneId = rawGeneId || rawFeatId;
      if (!geneId) continue;

      if (!byChr.has(seqId)) byChr.set(seqId, new Map<string, string>());
      const chrMap = byChr.get(seqId)!;

      // Prefer feature_name from 'gene' rows; otherwise only set if not yet seen
      if (rowType === 'gene') {
        chrMap.set(geneId, rawFeatName || geneId);
      } else if (!chrMap.has(geneId)) {
        chrMap.set(geneId, geneId);
      }
    }

    return Array.from(byChr.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([seqId, geneMap]) => {
        const allGenes = Array.from(geneMap.entries()).map(([geneId, geneName]) => ({
          geneId,
          geneName,
        }));
        return {
          seqId,
          geneCount: allGenes.length,
          genes: allGenes.slice(0, maxPerChr),
        };
      });
  } catch {
    return [];
  }
}

