import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { createManifest, detectContent, EvidenceIntegrityError, evidenceRoot, LocalEvidenceStore, markRemoved, parseManifest } from '@proofloop/evidence-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const RUN = '3f2b8c1e-0d4a-4f6b-9a7c-1234567890ab';
const FILE = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const CONTENT = Buffer.from('hello evidence');

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR')]);
const zip = (entry: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(entry), Buffer.from([0, 255, 0])]);
const ebml = (docType: string) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82]), Buffer.from(docType)]);

let parent: string;
let root: string;
let store: LocalEvidenceStore;

beforeEach(async () => {
  parent = await fs.mkdtemp(path.join(os.tmpdir(), 'proofloop-evidence-test-'));
  root = path.join(parent, 'root');
  store = new LocalEvidenceStore(root);
});
afterEach(() => fs.rm(parent, { recursive: true, force: true }));

describe('detectContent', () => {
  it.each([
    ['png', png, 'screenshot', 'image/png'],
    ['jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]), 'screenshot', 'image/jpeg'],
    ['webm', ebml('webm'), 'video', 'video/webm'],
    ['playwrightTrace', zip('0-trace.trace'), 'trace', 'application/zip'],
    ['otherZip', zip('report.csv'), 'archive', 'application/zip'],
    ['utf8Text', Buffer.from('Fehler: ü\r\n\t\u001b[31mred'), 'text', 'text/plain'],
    ['html', Buffer.from('<script>alert(1)</script>'), 'text', 'text/plain'],
  ])('detectContent_%s_isRecognisedByItsBytes', (_name, content, type, contentType) => {
    expect(detectContent(content)).toEqual({ type, contentType });
  });

  it.each([
    ['empty', Buffer.alloc(0)],
    ['pngSignatureOnly', png.subarray(0, 8)],
    ['matroska', ebml('matroska')],
    ['windowsExecutable', Buffer.from('MZ\u0000\u0001')],
    ['invalidUtf8', Buffer.from([0x68, 0x69, 0xff, 0xfe])],
  ])('detectContent_%s_isRejected', (_name, content) => {
    expect(detectContent(content)).toBeNull();
  });
});

describe('LocalEvidenceStore', () => {
  it('open_savedFile_returnsTheSameBytesAndLeavesNoTemporaryFile', async () => {
    const saved = await store.save(RUN, FILE, 'text/plain', CONTENT);

    const stream = await store.open(RUN, { id: FILE, contentType: 'text/plain', ...saved });

    expect(await buffer(stream!)).toEqual(CONTENT);
    expect(saved.sizeBytes).toBe(CONTENT.length);
    expect(await fs.readdir(path.join(root, RUN))).toEqual([`${FILE}.txt`]);
  });

  it('open_missingFile_returnsNull', async () => {
    expect(await store.open(RUN, { id: FILE, contentType: 'text/plain', sizeBytes: 1, sha256: '' })).toBeNull();
  });

  it.each([
    ['sameLength', Buffer.from('HELLO evidence')],
    ['otherLength', Buffer.from('short')],
  ])('open_fileChangedOnDisk_%s_isRefused', async (_name, changed) => {
    const saved = await store.save(RUN, FILE, 'text/plain', CONTENT);
    await fs.writeFile(path.join(root, RUN, `${FILE}.txt`), changed);

    await expect(store.open(RUN, { id: FILE, contentType: 'text/plain', ...saved })).rejects.toThrow(EvidenceIntegrityError);
  });

  it('open_runDirectoryIsLinkOutOfTheRoot_returnsNull', async () => {
    const saved = await store.save(RUN, FILE, 'text/plain', CONTENT);
    const outside = path.join(parent, 'outside');
    await fs.rename(path.join(root, RUN), outside);
    await fs.symlink(outside, path.join(root, RUN), 'junction');

    expect(await store.open(RUN, { id: FILE, contentType: 'text/plain', ...saved })).toBeNull();
  });

  it.each(['..', '../outside', '', '.', RUN.toUpperCase(), `${RUN}/..`])('save_executionId_%j_isRefused', async (executionId) => {
    await expect(store.save(executionId, FILE, 'text/plain', CONTENT)).rejects.toThrow('Invalid execution id');
    await expect(store.removeExecution(executionId)).rejects.toThrow('Invalid execution id');
  });

  it('save_unknownContentTypeOrArtifactId_isRefused', async () => {
    await expect(store.save(RUN, '../x', 'text/plain', CONTENT)).rejects.toThrow('Invalid artifact id');
    await expect(store.save(RUN, FILE, 'text/html' as 'text/plain', CONTENT)).rejects.toThrow('content type');
  });

  it('listExecutions_foreignEntriesInRoot_areIgnored', async () => {
    await store.save(RUN, FILE, 'text/plain', CONTENT);
    await fs.mkdir(path.join(root, 'backup'));
    await fs.writeFile(path.join(root, FILE), 'a file with a valid name');

    expect((await store.listExecutions()).map((entry) => entry.executionId)).toEqual([RUN]);
  });

  it('listExecutions_rootDoesNotExistYet_isEmpty', async () => {
    expect(await store.listExecutions()).toEqual([]);
  });

  it('constructor_filesystemRoot_isRefused', () => {
    expect(() => new LocalEvidenceStore(path.parse(root).root)).toThrow('filesystem root');
  });

  it('evidenceRoot_withoutConfiguration_isInsideTheRepository', () => {
    expect(evidenceRoot({})).toBe(path.resolve(__dirname, '../../../storage/evidence'));
    expect(evidenceRoot({ EVIDENCE_STORAGE_DIR: root })).toBe(root);
  });
});

describe('manifest', () => {
  const item = { id: FILE, name: 'screenshot', type: 'screenshot', contentType: 'image/png', sizeBytes: 5, sha256: 'a'.repeat(64), testTitle: null } as const;
  const manifest = createManifest({ items: [item], skipped: [{ name: 'x', reason: 'EMPTY' }], skippedCount: 7, secretsInRun: true });

  it('parseManifest_createdManifest_roundTrips', () => {
    expect(manifest).toMatchObject({ storedCount: 1, types: ['screenshot'] });
    expect(parseManifest(JSON.parse(JSON.stringify(manifest)))).toEqual({
      items: [item], legacy: [], skipped: [{ name: 'x', reason: 'EMPTY' }], skippedCount: 7, secretsInRun: true, removedAt: null,
    });
  });

  it('markRemoved_storedManifest_keepsTheListButCountsNothing', () => {
    const removed = markRemoved(manifest, new Date('2026-02-01T00:00:00Z'));

    expect(removed).toMatchObject({ storedCount: 0, types: [], removedAt: '2026-02-01T00:00:00.000Z' });
    expect(parseManifest(removed).items).toHaveLength(1);
  });

  it('parseManifest_legacyArray_listsNamesWithoutFiles', () => {
    const { items, legacy } = parseManifest([{ id: 'art-1', name: 'a.png', type: 'screenshot', url: '/placeholder-evidence.png' }, null, 'x', {}]);

    expect(items).toEqual([]);
    expect(legacy).toEqual([
      { id: 'art-1', name: 'a.png', type: 'screenshot' },
      { id: 'legacy-2', name: 'Unnamed artifact', type: 'other' },
    ]);
  });

  it.each([null, undefined, 'text', 42, {}, { version: 2, items: [item] }, { version: 1 }, { version: 1, items: 'x', skipped: 3 }])(
    'parseManifest_unknownShape_%j_isEmpty',
    (value) => {
      expect(parseManifest(value)).toMatchObject({ items: [], legacy: [], skipped: [] });
    },
  );

  it('parseManifest_itemWithForeignPathOrType_isDropped', () => {
    const items = [{ ...item, id: '../../etc/passwd' }, { ...item, contentType: 'text/html' }, { ...item, contentType: 'constructor' }, { ...item, sha256: 'x' }];
    expect(parseManifest({ ...manifest, items }).items).toEqual([]);
  });
});
