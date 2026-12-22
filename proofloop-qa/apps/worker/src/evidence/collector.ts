import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  createManifest,
  detectContent,
  type ArtifactType,
  type EvidenceStore,
  type SkippedArtifact,
  type StoredArtifact,
} from '@proofloop/evidence-engine';
import type { ArtifactCollector, ArtifactContext } from '../sandbox/artifacts';
import { listCandidates, type Candidate } from './candidates';

const MB = 1024 * 1024;

export interface EvidenceLimits {
  /** Files looked at per run, stored or not. */
  maxFiles: number;
  maxRunBytes: number;
  maxFileBytes: number;
  maxBytesByType: Record<ArtifactType, number>;
  /** Copying files must not hold up the queue. */
  maxDurationMs: number;
}

export const DEFAULT_LIMITS: EvidenceLimits = {
  maxFiles: 50,
  maxRunBytes: 200 * MB,
  maxFileBytes: 50 * MB,
  maxBytesByType: { screenshot: 10 * MB, video: 50 * MB, trace: 50 * MB, archive: 50 * MB, text: MB },
  maxDurationMs: 5 * 60_000,
};

const FILE_TIMEOUT_MS = 60_000;
const MAX_SKIPPED_ENTRIES = 50;
const MAX_NAME_CHARS = 120;
const MAX_TITLE_CHARS = 300;
/** Control and text-direction characters could disguise a name in the UI. */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;
const WORKSPACE = '/work/';

export interface CollectorDeps {
  store: EvidenceStore;
  readFile: (container: string, file: string, maxBytes: number, timeoutMs: number) => Promise<Buffer | null>;
  /** Whether secret values reached the tests; null when that cannot be determined. */
  usesSecrets: (context: ArtifactContext) => Promise<boolean | null>;
  limits?: EvidenceLimits;
  now?: () => number;
}

/** Why a file was not stored. The UI translates the codes. */
class Skipped extends Error {}

/** Masks before cutting: half a secret would no longer be recognised. Cuts between characters. */
const label = (context: ArtifactContext, value: string, maxChars: number) =>
  Array.from(context.masker.mask(value).replace(UNSAFE_CHARACTERS, '')).slice(0, maxChars).join('');

/** The path is only ever used to read from the container, and only below the run's workspace. */
function containerPath(candidate: Candidate): string {
  const file = candidate.path ?? '';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(file) || path.posix.normalize(file) !== file || !file.startsWith(WORKSPACE)) throw new Skipped('INVALID_PATH');
  return file;
}

async function readCandidate(deps: CollectorDeps, limits: EvidenceLimits, context: ArtifactContext, candidate: Candidate): Promise<Buffer> {
  if (candidate.path === null && candidate.body !== null) return Buffer.from(candidate.body, 'base64');
  const content = await deps.readFile(context.container, containerPath(candidate), limits.maxFileBytes, FILE_TIMEOUT_MS);
  if (!content) throw new Skipped('UNREADABLE');
  return content;
}

/** Checks one file and returns what may be stored: text is masked, everything else is unchanged. */
function inspect(context: ArtifactContext, limits: EvidenceLimits, original: Buffer, budget: number) {
  if (original.length === 0) throw new Skipped('EMPTY');
  const detected = detectContent(original);
  if (!detected) throw new Skipped('UNSUPPORTED_TYPE');
  if (original.length > limits.maxBytesByType[detected.type]) throw new Skipped('FILE_SIZE_LIMIT');
  const content = detected.type === 'text' ? Buffer.from(context.masker.mask(original.toString('utf8')), 'utf8') : original;
  if (content.length > budget) throw new Skipped('RUN_SIZE_LIMIT');
  return { ...detected, content };
}

async function saveContent(store: EvidenceStore, executionId: string, id: string, file: ReturnType<typeof inspect>) {
  try {
    return await store.save(executionId, id, file.contentType, file.content);
  } catch (error) {
    console.error(`[evidence] Could not store a file of run ${executionId}: ${(error as Error).message}`);
    throw new Skipped('STORAGE_ERROR');
  }
}

/** Copies the attachments of a finished run out of its stopped container into the evidence store. */
export function createArtifactCollector(deps: CollectorDeps): ArtifactCollector {
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const now = deps.now ?? Date.now;

  const storeCandidate = async (context: ArtifactContext, candidate: Candidate, budget: number): Promise<StoredArtifact> => {
    const file = inspect(context, limits, await readCandidate(deps, limits, context, candidate), budget);
    const id = randomUUID();
    const saved = await saveContent(deps.store, context.executionId, id, file);
    return {
      id,
      name: label(context, candidate.name, MAX_NAME_CHARS) || 'attachment',
      type: file.type,
      contentType: file.contentType,
      ...saved,
      testTitle: label(context, candidate.testTitle, MAX_TITLE_CHARS) || null,
    };
  };

  const storeAll = async (context: ArtifactContext, candidates: Candidate[], items: StoredArtifact[]) => {
    const skipped: SkippedArtifact[] = [];
    const deadline = now() + limits.maxDurationMs;
    let budget = limits.maxRunBytes;
    for (const [index, candidate] of candidates.entries()) {
      context.signal.throwIfAborted();
      try {
        if (index >= limits.maxFiles) throw new Skipped('COUNT_LIMIT');
        if (now() > deadline) throw new Skipped('TIME_LIMIT');
        const item = await storeCandidate(context, candidate, budget);
        items.push(item);
        budget -= item.sizeBytes;
      } catch (error) {
        if (!(error instanceof Skipped)) throw error;
        skipped.push({ name: label(context, candidate.name, MAX_NAME_CHARS) || 'attachment', reason: error.message });
      }
    }
    context.signal.throwIfAborted();
    return skipped;
  };

  return async (context) => {
    const candidates = listCandidates(context.reports);
    if (candidates.length === 0) return null;
    const items: StoredArtifact[] = [];
    try {
      const secretsInRun = await deps.usesSecrets(context);
      const skipped = await storeAll(context, candidates, items);
      return createManifest({ items, skipped: skipped.slice(0, MAX_SKIPPED_ENTRIES), skippedCount: skipped.length, secretsInRun });
    } catch (error) {
      // Cancelled or failed: nothing will refer to these files.
      await Promise.allSettled(items.map((item) => deps.store.remove(context.executionId, item.id, item.contentType)));
      if (context.signal.aborted) return null;
      throw error;
    }
  };
}
