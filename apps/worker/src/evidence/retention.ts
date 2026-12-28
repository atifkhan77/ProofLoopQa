import { isEvidenceId, markRemoved, parseManifest, type EvidenceStore } from '@proofloop/evidence-engine';
import type { Prisma } from '@proofloop/prisma';

export const DEFAULT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
/** Files without a run are kept this long, in case the row is only just being restored or moved. */
const ORPHAN_GRACE_MS = 60 * 60_000;
const BATCH_SIZE = 200;
const ACTIVE = new Set(['PENDING', 'RUNNING']);

export interface EvidenceDirectory {
  executionId: string;
  modifiedAt: Date;
}

export interface RunRecord {
  id: string;
  status: string;
  createdAt: Date;
  endTime: Date | null;
}

export interface Removal {
  executionId: string;
  reason: 'RUN_DELETED' | 'EXPIRED';
}

/** Whole days from EVIDENCE_RETENTION_DAYS. Anything unusable means the default, never "delete all". */
export function retentionDays(value: string | undefined): number {
  const days = Number(value);
  return value?.trim() && Number.isInteger(days) && days >= 1 ? days : DEFAULT_RETENTION_DAYS;
}

/** Decides which evidence directories to delete: their run is gone, or finished too long ago. */
export function selectRemovals(directories: EvidenceDirectory[], runs: RunRecord[], now: Date, days: number): Removal[] {
  const byId = new Map(runs.map((run) => [run.id, run]));
  return directories.flatMap(({ executionId, modifiedAt }): Removal[] => {
    if (!isEvidenceId(executionId)) return [];
    const run = byId.get(executionId);
    if (!run) return now.getTime() - modifiedAt.getTime() > ORPHAN_GRACE_MS ? [{ executionId, reason: 'RUN_DELETED' }] : [];
    if (ACTIVE.has(run.status)) return [];
    const age = now.getTime() - (run.endTime ?? run.createdAt).getTime();
    return age > days * DAY_MS ? [{ executionId, reason: 'EXPIRED' }] : [];
  });
}

export interface RunRepository {
  findRuns(ids: string[]): Promise<RunRecord[]>;
  readArtifacts(id: string): Promise<unknown>;
  saveArtifacts(id: string, artifacts: Prisma.InputJsonValue): Promise<void>;
}

async function removeEvidence(store: EvidenceStore, runs: RunRepository, removal: Removal, now: Date): Promise<void> {
  if (removal.reason === 'EXPIRED') {
    // Row first: when the deletion fails, the next pass finds the directory again.
    const artifacts = await runs.readArtifacts(removal.executionId);
    if (parseManifest(artifacts).items.length > 0) await runs.saveArtifacts(removal.executionId, markRemoved(artifacts as object, now));
  }
  await store.removeExecution(removal.executionId);
}

/** One pass over the storage. A failing lookup throws before anything of that batch is deleted. */
export async function cleanUpEvidence(store: EvidenceStore, runs: RunRepository, days: number, signal: AbortSignal, now = new Date()): Promise<Removal[]> {
  const directories = await store.listExecutions();
  const removed: Removal[] = [];
  for (let start = 0; start < directories.length && !signal.aborted; start += BATCH_SIZE) {
    const batch = directories.slice(start, start + BATCH_SIZE);
    const records = await runs.findRuns(batch.map((directory) => directory.executionId));
    for (const removal of selectRemovals(batch, records, now, days)) {
      if (signal.aborted) break;
      try {
        await removeEvidence(store, runs, removal, now);
        removed.push(removal);
      } catch (error) {
        console.error(`[evidence] Could not remove the files of run ${removal.executionId}: ${(error as Error).message}`);
      }
    }
  }
  return removed;
}
