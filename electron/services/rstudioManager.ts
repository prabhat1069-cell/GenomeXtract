import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  ExtractionHistoryItem,
  GenomeProject,
  RStudioInfo,
  RStudioWorkspaceStatus,
} from '../../shared/types';

const execFileAsync = promisify(execFile);

function toSafeFileStem(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'GenomeXtractProject';
}

function toRPath(p: string | null | undefined): string {
  if (!p) return 'NULL';
  const normalized = p.replace(/\\/g, '/').replace(/"/g, '\\"');
  return `"${normalized}"`;
}

export class RStudioManager {
  async discoverRStudioExecutables(): Promise<string[]> {
    const candidates: string[] = [];
    const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env['LOCALAPPDATA'] || '';

    const staticCandidates = [
      path.join(programFiles, 'RStudio', 'rstudio.exe'),
      path.join(programFiles, 'RStudio', 'bin', 'rstudio.exe'),
      path.join(programFilesX86, 'RStudio', 'rstudio.exe'),
      path.join(programFilesX86, 'RStudio', 'bin', 'rstudio.exe'),
      ...(localAppData
        ? [
            path.join(localAppData, 'Programs', 'RStudio', 'rstudio.exe'),
            path.join(localAppData, 'Programs', 'RStudio', 'bin', 'rstudio.exe'),
          ]
        : []),
    ];

    for (const c of staticCandidates) {
      if (fs.existsSync(c)) candidates.push(c);
    }

    // Check PATH via `where rstudio`
    try {
      const { stdout } = await execFileAsync('where', ['rstudio'], { timeout: 3000 });
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && trimmed.toLowerCase().endsWith('.exe') && fs.existsSync(trimmed)) {
          candidates.push(trimmed);
        }
      }
    } catch {
      // Not on PATH
    }

    // Check Windows Registry for RStudio InstallPath
    for (const regKey of ['HKLM\\SOFTWARE\\RStudio', 'HKCU\\SOFTWARE\\RStudio']) {
      try {
        const { stdout } = await execFileAsync('reg', ['query', regKey, '/v', 'InstallPath'], {
          timeout: 3000,
        });
        const match = stdout.match(/InstallPath\s+REG_SZ\s+(.+)/i);
        if (match?.[1]) {
          const dir = match[1].trim();
          for (const rel of ['rstudio.exe', path.join('bin', 'rstudio.exe')]) {
            const exe = path.join(dir, rel);
            if (fs.existsSync(exe)) candidates.push(exe);
          }
        }
      } catch {
        // Key not present
      }
    }

    return Array.from(new Set(candidates.map((p) => path.resolve(p))));
  }

  private readRStudioVersion(executablePath: string): string | null {
    const baseDir = path.dirname(executablePath);
    const parentDir = path.dirname(baseDir);
    const versionCandidates = [
      path.join(baseDir, 'resources', 'app', 'package.json'),
      path.join(parentDir, 'resources', 'app', 'package.json'),
      path.join(baseDir, 'VERSION'),
      path.join(parentDir, 'VERSION'),
    ];
    for (const file of versionCandidates) {
      if (!fs.existsSync(file)) continue;
      try {
        const raw = fs.readFileSync(file, 'utf8').trim();
        if (file.endsWith('.json')) {
          const parsed = JSON.parse(raw) as { version?: string };
          if (parsed.version) return parsed.version;
        } else if (raw) {
          return raw.split(/\r?\n/)[0].trim();
        }
      } catch {
        // Ignore parse errors
      }
    }
    return null;
  }

  async inspectRStudio(configuredPath: string | null): Promise<RStudioInfo> {
    const discoveredPaths = await this.discoverRStudioExecutables();
    let executablePath: string | null = null;

    if (configuredPath && fs.existsSync(configuredPath)) {
      executablePath = path.resolve(configuredPath);
    } else if (discoveredPaths.length > 0) {
      executablePath = discoveredPaths[0];
    }

    return {
      detected: Boolean(executablePath),
      executablePath,
      discoveredPaths,
      version: executablePath ? this.readRStudioVersion(executablePath) : null,
    };
  }

  getWorkspaceStatus(project: GenomeProject): RStudioWorkspaceStatus {
    const stem = toSafeFileStem(project.name);
    const rprojPath = path.join(project.projectDir, `${stem}.Rproj`);
    const scriptsDir = path.join(project.projectDir, 'scripts');
    const starterScriptPath = path.join(scriptsDir, 'genomextract_workspace.R');
    const renvironPath = path.join(project.projectDir, '.Renviron');

    const scripts: RStudioWorkspaceStatus['scripts'] = [];
    if (fs.existsSync(scriptsDir)) {
      for (const entry of fs.readdirSync(scriptsDir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.toLowerCase().endsWith('.R'.toLowerCase())) {
          const full = path.join(scriptsDir, entry.name);
          const stat = fs.statSync(full);
          scripts.push({
            name: entry.name,
            path: full,
            updatedAt: stat.mtime.toISOString(),
          });
        }
      }
      scripts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }

    return {
      projectId: project.id,
      rprojPath,
      rprojExists: fs.existsSync(rprojPath),
      starterScriptPath,
      starterScriptExists: fs.existsSync(starterScriptPath),
      renvironPath,
      renvironExists: fs.existsSync(renvironPath),
      scripts,
    };
  }

  initWorkspace(
    project: GenomeProject,
    opts: { syncRLibraryPath?: string | null; overwriteScript?: boolean } = {}
  ): RStudioWorkspaceStatus {
    fs.mkdirSync(project.projectDir, { recursive: true });
    const scriptsDir = path.join(project.projectDir, 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });

    const status = this.getWorkspaceStatus(project);

    if (!status.rprojExists) {
      const rprojContent = [
        'Version: 1.0',
        '',
        'RestoreWorkspace: Default',
        'SaveWorkspace: Default',
        'AlwaysSaveHistory: Default',
        '',
        'EnableCodeIndexing: Yes',
        'UseSpacesForTab: Yes',
        'NumSpacesForTab: 2',
        'Encoding: UTF-8',
        '',
        'RnwWeave: Sweave',
        'LaTeX: pdfLaTeX',
        '',
      ].join('\n');
      fs.writeFileSync(status.rprojPath, rprojContent, 'utf8');
    }

    if (opts.syncRLibraryPath) {
      const libNorm = opts.syncRLibraryPath.replace(/\\/g, '/');
      fs.writeFileSync(status.renvironPath, `R_LIBS_USER="${libNorm}"\n`, 'utf8');
    }

    if (opts.overwriteScript || !status.starterScriptExists) {
      const outputsDir = path.join(project.projectDir, 'Outputs');
      const scriptContent = [
        `# GenomeXtract Desktop — RStudio Workspace Script`,
        `# Project: ${project.name} (${project.species}, ${project.assemblyVersion})`,
        `# Generated: ${new Date().toISOString()}`,
        ``,
        `PROJECT_DIR <- ${toRPath(project.projectDir)}`,
        `FASTA_PATH  <- ${toRPath(project.referenceFastaPath)}`,
        `FAI_PATH    <- ${toRPath(project.faiIndexPath)}`,
        `GFF3_PATH   <- ${toRPath(project.gff3Path)}`,
        `OUTPUTS_DIR <- ${toRPath(outputsDir)}`,
        ``,
        `# Load Bioconductor packages`,
        `library(Biostrings)`,
        `library(GenomicRanges)`,
        `library(Rsamtools)`,
        `library(rtracklayer)`,
        `library(GenomicFeatures)`,
        ``,
        `# Quick-start examples:`,
        `if (!is.null(GFF3_PATH) && file.exists(GFF3_PATH)) {`,
        `  message("Importing GFF3 annotations...")`,
        `  annotations <- rtracklayer::import(GFF3_PATH)`,
        `  genes <- annotations[annotations$type == "gene"]`,
        `  message("Loaded ", length(genes), " gene records.")`,
        `}`,
        ``,
        `if (!is.null(FASTA_PATH) && file.exists(FASTA_PATH)) {`,
        `  message("Reference FASTA ready at: ", FASTA_PATH)`,
        `  # fa <- Rsamtools::FaFile(FASTA_PATH)`,
        `  # Rsamtools::seqinfo(fa)`,
        `}`,
        ``,
      ].join('\n');
      fs.writeFileSync(status.starterScriptPath, scriptContent, 'utf8');
    }

    return this.getWorkspaceStatus(project);
  }

  createExtractionScript(project: GenomeProject, extraction: ExtractionHistoryItem): string {
    const scriptsDir = path.join(project.projectDir, 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });
    const scriptPath = path.join(scriptsDir, `inspect_${extraction.id}.R`);

    const content = [
      `# GenomeXtract Extraction Inspection Script`,
      `# Run ID: ${extraction.id} (${extraction.label || extraction.selectionMode})`,
      `# Project: ${project.name}`,
      ``,
      `library(Biostrings)`,
      ``,
      `OUTPUT_DIR <- ${toRPath(extraction.outputDir)}`,
      `ANNOTATION_CSV <- ${toRPath(extraction.annotationCsvPath)}`,
      `GENE_FASTA <- ${toRPath(extraction.geneFastaPath)}`,
      `TRANSCRIPT_FASTA <- ${toRPath(extraction.transcriptFastaPath)}`,
      `CDS_FASTA <- ${toRPath(extraction.cdsFastaPath)}`,
      `PROTEIN_FASTA <- ${toRPath(extraction.proteinFastaPath)}`,
      ``,
      `if (!is.null(ANNOTATION_CSV) && file.exists(ANNOTATION_CSV)) {`,
      `  summary_df <- read.csv(ANNOTATION_CSV, stringsAsFactors = FALSE)`,
      `  View(summary_df)`,
      `}`,
      ``,
      `if (!is.null(GENE_FASTA) && file.exists(GENE_FASTA)) {`,
      `  gene_seqs <- Biostrings::readDNAStringSet(GENE_FASTA)`,
      `  print(gene_seqs)`,
      `}`,
      ``,
      `if (!is.null(PROTEIN_FASTA) && file.exists(PROTEIN_FASTA)) {`,
      `  protein_seqs <- Biostrings::readAAStringSet(PROTEIN_FASTA)`,
      `  print(protein_seqs)`,
      `}`,
      ``,
    ].join('\n');

    fs.writeFileSync(scriptPath, content, 'utf8');
    return scriptPath;
  }

  launchRStudio(executablePath: string, targetFile?: string | null): void {
    if (!fs.existsSync(executablePath)) {
      throw new Error(`RStudio executable not found at: ${executablePath}`);
    }
    const args: string[] = [];
    if (targetFile) {
      if (!fs.existsSync(targetFile)) {
        throw new Error(`Target file not found: ${targetFile}`);
      }
      args.push(path.resolve(targetFile));
    }

    const child = spawn(executablePath, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  }
}
