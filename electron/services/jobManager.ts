import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';
import type { JobType, ProcessingJob } from '../../shared/types';
import { DatabaseService } from '../db/database';
import { RExecutionHandle, RRunner } from './rRunner';

export class JobManager {
  private db: DatabaseService;
  private rRunner: RRunner;
  private logsRootDir: string;
  private activeHandles = new Map<string, RExecutionHandle<unknown>>();
  private windowGetter: () => BrowserWindow | null;

  constructor(
    db: DatabaseService,
    rRunner: RRunner,
    logsRootDir: string,
    windowGetter: () => BrowserWindow | null
  ) {
    this.db = db;
    this.rRunner = rRunner;
    this.logsRootDir = logsRootDir;
    this.windowGetter = windowGetter;
    fs.mkdirSync(this.logsRootDir, { recursive: true });
    this.reconcileStaleJobs();
  }

  private reconcileStaleJobs(): void {
    const stale = this.db.listJobs().filter((j) => j.status === 'running');
    const now = new Date().toISOString();
    for (const j of stale) {
      this.db.upsertJob({
        ...j,
        status: 'cancelled',
        endTime: j.endTime ?? now,
        progressMessage: 'Interrupted (previous session closed)',
        errorDetails: 'Job was still marked running when the application restarted.',
      });
    }
  }

  private emitJobUpdate(job: ProcessingJob): void {
    this.db.upsertJob(job);
    const win = this.windowGetter();
    if (win && !win.isDestroyed()) {
      win.webContents.send('jobs:updated', job);
    }
  }

  createManualJob(params: {
    projectId: string | null;
    projectName: string | null;
    jobType: JobType;
    progressMessage?: string;
    outputPath?: string | null;
  }): ProcessingJob {
    const id = `job_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`;
    const job: ProcessingJob = {
      id,
      projectId: params.projectId,
      projectName: params.projectName,
      jobType: params.jobType,
      status: 'running',
      progress: 0,
      progressMessage: params.progressMessage || 'Starting...',
      startTime: new Date().toISOString(),
      endTime: null,
      logPath: path.join(this.logsRootDir, `${id}.log`),
      outputPath: params.outputPath ?? null,
      errorDetails: null,
      resultJson: null,
    };
    this.emitJobUpdate(job);
    return job;
  }

  updateJobProgress(job: ProcessingJob, progress: number, message: string): ProcessingJob {
    const updated: ProcessingJob = {
      ...job,
      progress: Math.max(0, Math.min(100, progress)),
      progressMessage: message,
    };
    this.emitJobUpdate(updated);
    return updated;
  }

  completeJob(job: ProcessingJob, outputPath: string | null, result: unknown): ProcessingJob {
    const updated: ProcessingJob = {
      ...job,
      status: 'completed',
      progress: 100,
      progressMessage: 'Completed',
      endTime: new Date().toISOString(),
      outputPath: outputPath ?? job.outputPath,
      resultJson: result ? JSON.stringify(result) : null,
    };
    this.emitJobUpdate(updated);
    return updated;
  }

  failJob(job: ProcessingJob, err: unknown): ProcessingJob {
    const msg = err instanceof Error ? err.message : String(err);
    const updated: ProcessingJob = {
      ...job,
      status: msg.includes('cancelled') ? 'cancelled' : 'failed',
      endTime: new Date().toISOString(),
      errorDetails: msg,
      progressMessage: msg.includes('cancelled') ? 'Cancelled' : 'Failed',
    };
    this.emitJobUpdate(updated);
    return updated;
  }

  async runRJob<T>(options: {
    projectId: string | null;
    projectName: string | null;
    jobType: JobType;
    rExecutable: string;
    managedLibDir?: string | null;
    action: string;
    params: Record<string, unknown>;
    outputPath?: string | null;
    initialMessage?: string;
  }): Promise<{ job: ProcessingJob; data: T }> {
    let job = this.createManualJob({
      projectId: options.projectId,
      projectName: options.projectName,
      jobType: options.jobType,
      progressMessage: options.initialMessage || `Running ${options.action}...`,
      outputPath: options.outputPath ?? null,
    });

    const handle = this.rRunner.execute<T>({
      rExecutable: options.rExecutable,
      managedLibDir: options.managedLibDir,
      request: {
        action: options.action,
        params: options.params,
        logPath: job.logPath || undefined,
      },
      onProgress: (percent, msg) => {
        job = this.updateJobProgress(job, percent, msg);
      },
      onLog: (line) => {
        if (job.logPath) {
          try {
            fs.appendFileSync(job.logPath, `${line}\n`, 'utf8');
          } catch {
            // Ignore log write error
          }
        }
      },
    });

    this.activeHandles.set(job.id, handle as RExecutionHandle<unknown>);

    try {
      const response = await handle.promise;
      const completed = this.completeJob(job, options.outputPath ?? null, response.data);
      return { job: completed, data: response.data as T };
    } catch (err) {
      this.failJob(job, err);
      throw err;
    } finally {
      this.activeHandles.delete(job.id);
    }
  }

  cancelJob(jobId: string): boolean {
    const handle = this.activeHandles.get(jobId);
    if (handle) {
      handle.cancel();
      return true;
    }
    const existing = this.db.listJobs().find((j) => j.id === jobId);
    if (existing && existing.status === 'running') {
      this.emitJobUpdate({
        ...existing,
        status: 'cancelled',
        endTime: existing.endTime ?? new Date().toISOString(),
        progressMessage: 'Cancelled',
        errorDetails: 'Job cancelled (no active subprocess handle found).',
      });
      return true;
    }
    return false;
  }

  readJobLog(jobId: string): string {
    const jobs = this.db.listJobs();
    const job = jobs.find((j) => j.id === jobId);
    if (!job?.logPath || !fs.existsSync(job.logPath)) return '';
    return fs.readFileSync(job.logPath, 'utf8');
  }
}

