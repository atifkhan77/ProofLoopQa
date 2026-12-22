import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createManifest, LocalEvidenceStore } from '@proofloop/evidence-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanUpEvidence, DEFAULT_RETENTION_DAYS, retentionDays, selectRemovals, type RunRecord, type RunRepository } from '../src/evidence/retention';

const NOW = new Date('2026-06-30T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const id = (digit: number) => `00000000-0000-4000-8000-00000000000${digit}`;
const run = (digit: number, status: string, endTime: Date | null, createdAt = daysAgo(90)): RunRecord => ({ id: id(digit), status, createdAt, endTime });
const directory = (executionId: string, modifiedAt = daysAgo(90)) => ({ executionId, modifiedAt });

describe('retentionDays', () => {
  it.each([[undefined, 30], ['', 30], [' ', 30], ['0', 30], ['-5', 30], ['1.5', 30], ['soon', 30], ['7', 7]])('retentionDays_%j_is%i', (value, expected) => {
    expect(retentionDays(value)).toBe(expected);
  });
});

describe('selectRemovals', () => {
  it('selectRemovals_finishedLongAgo_isExpired', () => {
    expect(selectRemovals([directory(id(1))], [run(1, 'FAILED', daysAgo(31))], NOW, 30)).toEqual([{ executionId: id(1), reason: 'EXPIRED' }]);
  });

  it.each([
    ['finishedRecently', run(1, 'FAILED', daysAgo(29))],
    ['stillRunning', run(1, 'RUNNING', null)],
    ['stillQueued', run(1, 'PENDING', null)],
  ])('selectRemovals_%s_isKept', (_name, record) => {
    expect(selectRemovals([directory(id(1))], [record], NOW, 30)).toEqual([]);
  });

  it('selectRemovals_runWithoutRow_isRemovedAfterTheGracePeriod', () => {
    const directories = [directory(id(1)), directory(id(2), new Date(NOW.getTime() - 60_000))];
    expect(selectRemovals(directories, [], NOW, 30)).toEqual([{ executionId: id(1), reason: 'RUN_DELETED' }]);
  });

  it('selectRemovals_nameThatIsNoExecutionId_isNeverSelected', () => {
    expect(selectRemovals([directory('..'), directory('backup'), directory('')], [], NOW, 30)).toEqual([]);
  });
});

describe('cleanUpEvidence', () => {
  let root: string;
  let store: LocalEvidenceStore;
  const signal = new AbortController().signal;
  const FILE = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  const repository = (records: RunRecord[], artifacts: unknown = null) => ({
    findRuns: vi.fn(async () => records),
    readArtifacts: vi.fn(async () => artifacts),
    saveArtifacts: vi.fn(async () => undefined),
  }) satisfies RunRepository;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofloop-evidence-test-'));
    store = new LocalEvidenceStore(root);
    for (const digit of [1, 2]) {
      await store.save(id(digit), FILE, 'text/plain', Buffer.from('x'));
      await fs.utimes(path.join(root, id(digit)), daysAgo(90), daysAgo(90));
    }
    await fs.mkdir(path.join(root, 'backup'));
  });
  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('cleanUp_expiredAndRecentRun_removesOnlyTheExpiredOneAndMarksItsRow', async () => {
    const saved = { sizeBytes: 1, sha256: 'a'.repeat(64) };
    const manifest = createManifest({
      items: [{ id: FILE, name: 'x', type: 'text', contentType: 'text/plain', testTitle: null, ...saved }], skipped: [], skippedCount: 0, secretsInRun: false,
    });
    const runs = repository([run(1, 'FAILED', daysAgo(40)), run(2, 'FAILED', daysAgo(1))], manifest);

    await cleanUpEvidence(store, runs, DEFAULT_RETENTION_DAYS, signal, NOW);

    expect((await fs.readdir(root)).sort()).toEqual([id(2), 'backup']);
    expect(runs.saveArtifacts).toHaveBeenCalledExactlyOnceWith(id(1), expect.objectContaining({ storedCount: 0, removedAt: NOW.toISOString() }));
  });

  it('cleanUp_deletedRuns_removesTheirFilesOnly', async () => {
    const removed = await cleanUpEvidence(store, repository([]), 30, signal, NOW);
    expect(removed).toHaveLength(2);
    expect(await fs.readdir(root)).toEqual(['backup']);
  });

  it('cleanUp_databaseDown_deletesNothing', async () => {
    const runs = { ...repository([]), findRuns: vi.fn(async () => Promise.reject(new Error('down'))) };
    await expect(cleanUpEvidence(store, runs, 30, signal, NOW)).rejects.toThrow('down');
    expect(await fs.readdir(root)).toHaveLength(3);
  });
});
