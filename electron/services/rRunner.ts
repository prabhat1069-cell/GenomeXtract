import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export interface RJobRequest {
  action: string;
  params: Record<string, unknown>;
  logPath?: string;
}

export interface RJobResponse<T = unknown> {
  ok: boolean;
  action: string;
  timestamp: string;
  data: T | null;
  error: string | null;
}

export interface RExecutionHandle<T = unknown> {
  promise: Promise<RJobResponse<T>>;
  cancel: () => void;
}

export class RRunner {
  private rScriptsDir: string;
  private tempDir: string;

  constructor(rScriptsDir: string, tempDir: string) {
    this.rScriptsDir = rScriptsDir;
    this.tempDir = tempDir;
    fs.mkdirSync(this.tempDir, { recursive: true });
  }

  execute<T = unknown>(options: {
    rExecutable: string;
    managedLibDir?: string | null;
    request: RJobRequest;
    onProgress?: (percent: number, message: string) => void;
    onLog?: (line: string) => void;
  }): RExecutionHandle<T> {
    const jobToken = randomUUID();
    const reqPath = path.join(this.tempDir, `req_${jobToken}.json`);
    const resPath = path.join(this.tempDir, `res_${jobToken}.json`);
    const cliScript = path.join(this.rScriptsDir, 'cli_runner.R');

    fs.writeFileSync(reqPath, JSON.stringify(options.request, null, 2), 'utf8');

    let child: ChildProcess | null = null;
    let cancelled = false;

    const promise = new Promise<RJobResponse<T>>((resolve, reject) => {
      const args = [
        '--vanilla',
        cliScript,
        reqPath,
        resPath,
        this.rScriptsDir,
        options.managedLibDir || '',
      ];

      child = spawn(options.rExecutable, args, {
        windowsHide: true,
        env: {
          ...process.env,
          ...(options.managedLibDir ? { R_LIBS_USER: options.managedLibDir } : {}),
        },
      });

      let stdoutBuffer = '';
      let stderrBuffer = '';

      child.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuffer += chunk.toString('utf8');
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('GX_PROGRESS:')) {
            try {
              const parsed = JSON.parse(line.slice('GX_PROGRESS:'.length));
              options.onProgress?.(Number(parsed.percent ?? 0), String(parsed.message ?? ''));
            } catch {
              // Ignore malformed progress line
            }
          } else if (line.trim()) {
            options.onLog?.(line);
          }
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderrBuffer += text;
        for (const line of text.split(/\r?\n/)) {
          if (line.trim()) options.onLog?.(line);
        }
      });

      child.on('error', (err) => {
        this.cleanupFiles(reqPath, resPath);
        reject(new Error(`Failed to launch Rscript (${options.rExecutable}): ${err.message}`));
      });

      child.on('close', (code) => {
        try {
          if (cancelled) {
            reject(new Error('Job cancelled by user.'));
            return;
          }
          if (fs.existsSync(resPath)) {
            const raw = fs.readFileSync(resPath, 'utf8');
            const parsed = JSON.parse(raw) as RJobResponse<T>;
            if (parsed.ok) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || `R engine failed with exit code ${code}`));
            }
            return;
          }
          reject(
            new Error(
              `R process exited with code ${code} without producing a response.${
                stderrBuffer ? `\nDetails: ${stderrBuffer.slice(-1200)}` : ''
              }`
            )
          );
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        } finally {
          this.cleanupFiles(reqPath, resPath);
        }
      });
    });

    return {
      promise,
      cancel: () => {
        cancelled = true;
        if (child && !child.killed) {
          child.kill('SIGTERM');
          setTimeout(() => {
            if (child && !child.killed) child.kill('SIGKILL');
          }, 1500);
        }
      },
    };
  }

  private cleanupFiles(...paths: string[]): void {
    for (const p of paths) {
      try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

