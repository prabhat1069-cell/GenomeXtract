import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { RRunner } from '../../electron/services/rRunner';
import { RuntimeManager } from '../../electron/services/runtimeManager';
import type { FastaValidationReport, SplitResult } from '../../shared/types';

describe('R Bioinformatics Engine Integration', () => {
  const rDir = path.resolve(__dirname, '../../R');
  const fixtureFasta = path.resolve(__dirname, '../fixtures/sample_genome.fasta');

  it('detects Rscript on Windows and validates + splits FASTA via streaming R modules', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gx-r-test-'));
    const runner = new RRunner(rDir, tmpDir);
    const runtimeMgr = new RuntimeManager(runner, path.join(tmpDir, 'r-rt'), path.join(tmpDir, 'r-lib'));
    const exes = await runtimeMgr.discoverWindowsRExecutables();
    expect(exes.length).toBeGreaterThan(0);

    const exe = exes[0];

    // 1. Validate FASTA
    const valRes = await runner.execute<FastaValidationReport>({
      rExecutable: exe,
      request: {
        action: 'validate_fasta',
        params: { fastaPath: fixtureFasta, chunkLines: 10 },
      },
    }).promise;

    expect(valRes.ok).toBe(true);
    expect(valRes.data?.recordCount).toBe(4);
    expect(valRes.data?.validationStatus).toBe('valid');
    expect(valRes.data?.records.map((r) => r.seqId)).toEqual([
      'chr1',
      'Chr02',
      'scaffold_10',
      'NC_000003.1',
    ]);

    // 2. Test gzipped FASTA streaming validation
    const gzPath = path.join(tmpDir, 'sample.fasta.gz');
    fs.writeFileSync(gzPath, zlib.gzipSync(fs.readFileSync(fixtureFasta)));
    const gzVal = await runner.execute<FastaValidationReport>({
      rExecutable: exe,
      request: {
        action: 'validate_fasta',
        params: { fastaPath: gzPath, chunkLines: 10 },
      },
    }).promise;
    expect(gzVal.data?.isCompressed).toBe(true);
    expect(gzVal.data?.recordCount).toBe(4);
    expect(gzVal.data?.totalLength).toBe(valRes.data?.totalLength);

    // 3. Test selective chromosome splitting + integrity verification
    const splitDir = path.join(tmpDir, 'FASTA_Chromosomes');
    const reportsDir = path.join(tmpDir, 'Reports');
    const splitRes = await runner.execute<SplitResult>({
      rExecutable: exe,
      request: {
        action: 'split_chromosomes',
        params: {
          fastaPath: fixtureFasta,
          outputDir: splitDir,
          reportsDir,
          selectedSeqIds: ['chr1', 'NC_000003.1'],
          chunkLines: 5,
        },
      },
    }).promise;

    expect(splitRes.data?.totalSplit).toBe(2);
    expect(splitRes.data?.failedCount).toBe(0);
    expect(fs.existsSync(splitRes.data!.summaryCsvPath)).toBe(true);
    expect(fs.existsSync(splitRes.data!.reportTxtPath)).toBe(true);
    expect(fs.existsSync(path.join(splitDir, 'chr1.fasta'))).toBe(true);
    expect(fs.existsSync(path.join(splitDir, 'NC_000003.1.fasta'))).toBe(true);

    // 4. Test duplicate ID & invalid base detection
    const badFasta = path.join(tmpDir, 'bad.fasta');
    fs.writeFileSync(badFasta, '>chrA\nACGTXYZ\n>chrA\n\n', 'utf8');
    const badVal = await runner.execute<FastaValidationReport>({
      rExecutable: exe,
      request: {
        action: 'validate_fasta',
        params: { fastaPath: badFasta },
      },
    }).promise;
    expect(badVal.data?.validationStatus).toBe('invalid');
    expect(badVal.data?.duplicateIds).toContain('chrA');
    expect(badVal.data?.invalidRecords.length).toBeGreaterThan(0);
    expect(badVal.data?.emptyRecords.length).toBe(1);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 30000);
});

