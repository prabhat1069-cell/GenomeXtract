import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { RPackageStatus, RRuntimeInfo, RuntimeMode } from '../../shared/types';
import { RRunner } from './rRunner';

const execFileAsync = promisify(execFile);

const REQUIRED_PACKAGES_FALLBACK: Array<{
  name: string;
  source: 'CRAN' | 'Bioconductor';
  required: boolean;
  minVersion: string;
}> = [
  { name: 'jsonlite', source: 'CRAN', required: true, minVersion: '1.8.0' },
  { name: 'BiocManager', source: 'CRAN', required: true, minVersion: '1.30.0' },
  { name: 'Biostrings', source: 'Bioconductor', required: true, minVersion: '2.66.0' },
  { name: 'GenomicRanges', source: 'Bioconductor', required: true, minVersion: '1.50.0' },
  { name: 'Rsamtools', source: 'Bioconductor', required: true, minVersion: '2.14.0' },
  { name: 'rtracklayer', source: 'Bioconductor', required: true, minVersion: '1.58.0' },
  { name: 'GenomicFeatures', source: 'Bioconductor', required: true, minVersion: '1.50.0' },
  { name: 'BiocParallel', source: 'Bioconductor', required: false, minVersion: '1.32.0' },
];

export class RuntimeManager {
  private rRunner: RRunner;
  private managedRuntimeDir: string;
  private managedLibraryDir: string;

  constructor(rRunner: RRunner, managedRuntimeDir: string, managedLibraryDir: string) {
    this.rRunner = rRunner;
    this.managedRuntimeDir = managedRuntimeDir;
    this.managedLibraryDir = managedLibraryDir;
    fs.mkdirSync(this.managedRuntimeDir, { recursive: true });
    fs.mkdirSync(this.managedLibraryDir, { recursive: true });
  }

  async discoverWindowsRExecutables(): Promise<string[]> {
    const candidates: string[] = [];

    // 1. Check bundled/managed R executable inside managedRuntimeDir
    const managedExe = path.join(this.managedRuntimeDir, 'bin', 'x64', 'Rscript.exe');
    if (fs.existsSync(managedExe)) {
      candidates.push(managedExe);
    }

    // 2. Scan standard Windows C:\Program Files\R\R-*\bin\x64\Rscript.exe
    const programFilesDirs = [
      process.env['ProgramFiles'] || 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
      path.join(process.env['LOCALAPPDATA'] || '', 'Programs', 'R'),
    ].filter(Boolean);

    for (const pf of programFilesDirs) {
      const rRoot = pf.endsWith('R') ? pf : path.join(pf, 'R');
      if (fs.existsSync(rRoot)) {
        try {
          const versions = fs.readdirSync(rRoot).sort().reverse();
          for (const ver of versions) {
            const p64 = path.join(rRoot, ver, 'bin', 'x64', 'Rscript.exe');
            const pBin = path.join(rRoot, ver, 'bin', 'Rscript.exe');
            if (fs.existsSync(p64)) candidates.push(p64);
            else if (fs.existsSync(pBin)) candidates.push(pBin);
          }
        } catch {
          // Ignore unreadable dirs
        }
      }
    }

    // 3. Check PATH via `where Rscript`
    try {
      const { stdout } = await execFileAsync('where.exe', ['Rscript'], { windowsHide: true });
      for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && fs.existsSync(trimmed)) {
          candidates.push(trimmed);
        }
      }
    } catch {
      // Not on PATH
    }

    return Array.from(new Set(candidates.map((c) => path.resolve(c))));
  }

  resolveActiveExecutable(
    mode: RuntimeMode,
    customRExecutable: string | null,
    discovered: string[]
  ): string | null {
    if (customRExecutable && fs.existsSync(customRExecutable)) {
      return path.resolve(customRExecutable);
    }
    if (mode === 'managed') {
      const managedExe = path.join(this.managedRuntimeDir, 'bin', 'x64', 'Rscript.exe');
      if (fs.existsSync(managedExe)) return managedExe;
    }
    // Fallback to discovered existing R (without modifying its system library)
    return discovered.length > 0 ? discovered[0] : null;
  }

  async inspectRuntime(
    mode: RuntimeMode,
    customRExecutable: string | null,
    managedLibOverride?: string
  ): Promise<RRuntimeInfo> {
    const libDir = managedLibOverride || this.managedLibraryDir;
    const discovered = await this.discoverWindowsRExecutables();
    const exe = this.resolveActiveExecutable(mode, customRExecutable, discovered);

    if (!exe) {
      return {
        mode,
        detected: false,
        rExecutablePath: null,
        rVersion: null,
        biocVersion: null,
        libraryPaths: [],
        managedLibraryPath: libDir,
        managedRuntimePath: this.managedRuntimeDir,
        existingRPaths: discovered,
        packages: REQUIRED_PACKAGES_FALLBACK.map((p) => ({
          ...p,
          installed: false,
          version: null,
          compatible: false,
          location: null,
        })),
        installedCount: 0,
        missingCount: REQUIRED_PACKAGES_FALLBACK.length,
        status: 'not_found',
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const handle = this.rRunner.execute<{
        runtime: {
          rExecutablePath: string;
          rVersion: string;
          biocVersion: string | null;
          libraryPaths: string[];
        };
        packages: RPackageStatus[];
        installedCount: number;
        missingCount: number;
        status: RRuntimeInfo['status'];
      }>({
        rExecutable: exe,
        managedLibDir: mode === 'managed' ? libDir : null,
        request: {
          action: 'runtime_check',
          params: {
            mode,
            managedLibDir: mode === 'managed' ? libDir : null,
          },
        },
      });

      const res = await handle.promise;
      const d = res.data!;
      return {
        mode,
        detected: true,
        rExecutablePath: d.runtime.rExecutablePath || exe,
        rVersion: d.runtime.rVersion,
        biocVersion: d.runtime.biocVersion,
        libraryPaths: d.runtime.libraryPaths,
        managedLibraryPath: libDir,
        managedRuntimePath: this.managedRuntimeDir,
        existingRPaths: discovered,
        packages: d.packages,
        installedCount: d.installedCount,
        missingCount: d.missingCount,
        status: d.status,
        checkedAt: new Date().toISOString(),
      };
    } catch {
      // Fallback if jsonlite wasn't installed in that R yet
      let ver = null;
      try {
        const { stdout, stderr } = await execFileAsync(exe, ['--version'], { windowsHide: true });
        const match = (stdout + stderr).match(/version\s+(\d+\.\d+\.\d+)/i);
        ver = match ? match[1] : null;
      } catch {
        ver = null;
      }
      return {
        mode,
        detected: true,
        rExecutablePath: exe,
        rVersion: ver,
        biocVersion: null,
        libraryPaths: [],
        managedLibraryPath: libDir,
        managedRuntimePath: this.managedRuntimeDir,
        existingRPaths: discovered,
        packages: REQUIRED_PACKAGES_FALLBACK.map((p) => ({
          ...p,
          installed: false,
          version: null,
          compatible: false,
          location: null,
        })),
        installedCount: 0,
        missingCount: REQUIRED_PACKAGES_FALLBACK.length,
        status: 'missing_packages',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}

