import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { LocalEvidenceStore, parseManifest, type EvidenceManifest } from '@proofloop/evidence-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createArtifactCollector, DEFAULT_LIMITS, type CollectorDeps, type EvidenceLimits } from '../src/evidence/collector';
import { usesSecrets } from '../src/evidence/secrets-in-run';
import type { ArtifactContext } from '../src/sandbox/artifacts';
import type { JsonReport } from '../src/sandbox/report';
import { createSecretMasker } from '../src/secrets';

const RUN = '3f2b8c1e-0d4a-4f6b-9a7c-1234567890ab';
const SECRET = 'test-fake-secret-4711';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(100)]);
const DIR = '/work/generated/test-results';

interface Attachment {
  name: string;
  path?: unknown;
  body?: string;
}
const reportOf = (attachments: Attachment[], status = 'unexpected', title = 'login fails') =>
  ({ suites: [{ title: 'a.spec.ts', specs: [{ title, tests: [{ status, results: [{ attachments }] }] }] }] }) as unknown as JsonReport;

let root: string;
let files: Record<string, Buffer>;
let abort: AbortController;

const context = (...reports: JsonReport[]): ArtifactContext => ({
  executionId: RUN, container: 'c', outputDirs: [DIR], reports, masker: createSecretMasker([SECRET]), signal: abort.signal,
});

function collector(overrides: Partial<CollectorDeps> & { limit?: Partial<EvidenceLimits> } = {}) {
  const { limit, ...deps } = overrides;
  const readFile = vi.fn(async (_container: string, file: string) => files[file] ?? null);
  const collect = createArtifactCollector({
    store: new LocalEvidenceStore(root), readFile, usesSecrets: async () => false, limits: { ...DEFAULT_LIMITS, ...limit }, ...deps,
  });
  return { readFile, run: async (...reports: JsonReport[]) => (await collect(context(...reports))) as unknown as EvidenceManifest };
}
const storedFiles = () => fs.readdir(path.join(root, RUN)).catch(() => []);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofloop-evidence-test-'));
  files = { [`${DIR}/a.png`]: PNG };
  abort = new AbortController();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe('createArtifactCollector', () => {
  it('collect_noAttachments_returnsNullInsteadOfAnEmptyRecord', async () => {
    expect(await collector().run(reportOf([]))).toBeNull();
  });

  it('collect_screenshotOfFailedTest_isStoredUnchangedUnderAServerName', async () => {
    const manifest = await collector().run(reportOf([{ name: 'screenshot', path: `${DIR}/a.png` }]));

    expect(manifest.items).toMatchObject([{ name: 'screenshot', type: 'screenshot', contentType: 'image/png', sizeBytes: PNG.length, testTitle: 'login fails' }]);
    const stream = await new LocalEvidenceStore(root).open(RUN, parseManifest(manifest).items[0]);
    expect(await buffer(stream!)).toEqual(PNG);
    expect(await storedFiles()).toEqual([`${manifest.items[0].id}.png`]);
  });

  it('collect_textWithSecret_isMaskedInContentNameAndTitle', async () => {
    files[`${DIR}/log.txt`] = Buffer.from(`token=${SECRET}`);

    const manifest = await collector().run(reportOf([{ name: `log ${SECRET}\u202egnp.txt`, path: `${DIR}/log.txt` }], 'unexpected', `uses ${SECRET}`));

    const [file] = await storedFiles();
    expect(await fs.readFile(path.join(root, RUN, file), 'utf8')).toBe('token=***');
    expect(manifest.items[0]).toMatchObject({ name: 'log ***gnp.txt', testTitle: 'uses ***', sizeBytes: 'token=***'.length });
    expect(JSON.stringify(manifest)).not.toContain(SECRET);
  });

  it('collect_inlineBody_isStored', async () => {
    const manifest = await collector().run(reportOf([{ name: 'note', body: Buffer.from('hello').toString('base64') }]));
    expect(manifest.items).toMatchObject([{ type: 'text', sizeBytes: 5 }]);
  });

  it('collect_typeClaimedByNameOnly_isDecidedByContent', async () => {
    files[`${DIR}/fake.png`] = Buffer.from('MZ\u0000\u0001');
    const manifest = await collector().run(reportOf([{ name: 'screenshot.png', path: `${DIR}/fake.png` }]));
    expect(manifest).toMatchObject({ storedCount: 0, items: [], skipped: [{ name: 'screenshot.png', reason: 'UNSUPPORTED_TYPE' }] });
  });

  it.each([['parent', '/work/../etc/passwd'], ['outside', '/etc/passwd'], ['relative', 'a.png'], ['nul', '/work/a\u0000.png'], ['object', { a: 1 }]])(
    'collect_%sPath_isNeverRead',
    async (_name, file) => {
      const { run, readFile } = collector();
      const manifest = await run(reportOf([{ name: 'x', path: file }]));
      expect(manifest.skipped).toEqual([{ name: 'x', reason: 'INVALID_PATH' }]);
      expect(readFile).not.toHaveBeenCalled();
    },
  );

  it('collect_missingAndEmptyFiles_areRecordedWithTheReason', async () => {
    files[`${DIR}/empty`] = Buffer.alloc(0);
    const manifest = await collector().run(reportOf([{ name: 'gone', path: `${DIR}/gone` }, { name: 'empty', path: `${DIR}/empty` }]));
    expect(manifest.skipped).toEqual([{ name: 'gone', reason: 'UNREADABLE' }, { name: 'empty', reason: 'EMPTY' }]);
  });

  it('collect_moreFilesThanAllowed_keepsFailedTestsAndRecordsTheRest', async () => {
    const shot = { name: 'passing', path: `${DIR}/a.png` };
    const manifest = await collector({ limit: { maxFiles: 1 } }).run(reportOf([shot, shot], 'expected'), reportOf([{ ...shot, name: 'failing' }]));

    expect(manifest.items.map((item) => item.name)).toEqual(['failing']);
    expect(manifest).toMatchObject({ skippedCount: 2, skipped: [{ reason: 'COUNT_LIMIT' }, { reason: 'COUNT_LIMIT' }] });
  });

  it.each([
    ['fileLimit', { maxBytesByType: { ...DEFAULT_LIMITS.maxBytesByType, screenshot: 10 } }, 'FILE_SIZE_LIMIT', 0],
    ['runLimit', { maxRunBytes: PNG.length + 5 }, 'RUN_SIZE_LIMIT', 1],
  ])('collect_%sReached_skipsTheFile', async (_name, limit, reason, stored) => {
    const shot = { name: 's', path: `${DIR}/a.png` };
    const manifest = await collector({ limit }).run(reportOf([shot, shot]));
    expect(manifest.storedCount).toBe(stored);
    expect(manifest.skipped.at(-1)).toEqual({ name: 's', reason });
  });

  it('collect_tooSlow_skipsTheRemainingFiles', async () => {
    const times = [0, 0, DEFAULT_LIMITS.maxDurationMs + 1];
    const shot = { name: 's', path: `${DIR}/a.png` };
    const manifest = await collector({ now: () => times.shift() ?? 0 }).run(reportOf([shot, shot]));
    expect(manifest).toMatchObject({ storedCount: 1, skipped: [{ reason: 'TIME_LIMIT' }] });
  });

  it('collect_runCancelledMeanwhile_removesWhatWasStored', async () => {
    const readFile = vi.fn(async () => {
      if (readFile.mock.calls.length === 2) abort.abort();
      return PNG;
    });
    const shot = { name: 's', path: `${DIR}/a.png` };

    const manifest = await collector({ readFile }).run(reportOf([shot, shot, shot]));

    expect(manifest).toBeNull();
    expect(readFile).toHaveBeenCalledTimes(2);
    expect(await storedFiles()).toEqual([]);
  });

  it('collect_diskFull_isRecordedAndDoesNotFailTheRun', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new LocalEvidenceStore(root);
    vi.spyOn(store, 'save').mockRejectedValue(new Error('ENOSPC'));
    const manifest = await collector({ store }).run(reportOf([{ name: 's', path: `${DIR}/a.png` }]));
    expect(manifest.skipped).toEqual([{ name: 's', reason: 'STORAGE_ERROR' }]);
  });

  it('collect_malformedReport_doesNotThrow', async () => {
    const report = { suites: [null, { specs: 'x' }, { specs: [{ tests: [{ results: [{ attachments: [null, { name: 5, path: 7 }] }] }] }] }] };
    const manifest = await collector().run(report as unknown as JsonReport);
    expect(manifest.skipped).toEqual([{ name: 'attachment', reason: 'INVALID_PATH' }]);
  });

  it('collect_longEmojiName_isCutBetweenCharacters', async () => {
    const manifest = await collector().run(reportOf([{ name: `a${'😀'.repeat(200)}`, path: `${DIR}/a.png` }]));
    expect(Buffer.from(manifest.items[0].name, 'utf8').toString('utf8')).toBe(manifest.items[0].name);
    expect(Array.from(manifest.items[0].name)).toHaveLength(120);
  });
});

describe('usesSecrets', () => {
  const masker = createSecretMasker([SECRET]);
  const inspected = (output: string, code = 0) => async () => ({ code, timedOut: false, output });

  it.each([
    ['secretInEnvironment', `CI=1\nAPI_TOKEN=${SECRET}\n`, 0, true],
    ['noSecret', 'CI=1\n', 0, false],
    ['dockerFailed', '', 1, null],
    ['outputCutOff', 'x'.repeat(64_000), 0, null],
  ])('usesSecrets_%s_answersHonestly', async (_name, output, code, expected) => {
    expect(await usesSecrets({ container: 'c', masker }, inspected(output, code))).toBe(expected);
  });
});
