import { LocalEvidenceStore } from '@proofloop/evidence-engine';
import { prisma } from '@proofloop/prisma';
import type { ArtifactCollector } from '../sandbox/artifacts';
import { readContainerFile } from '../sandbox/docker';
import { createArtifactCollector } from './collector';
import { cleanUpEvidence, retentionDays, type RunRepository } from './retention';
import { usesSecrets } from './secrets-in-run';

const FIRST_CLEANUP_MS = 10_000;
const CLEANUP_INTERVAL_MS = Number(process.env.EVIDENCE_CLEANUP_INTERVAL_MS) || 60 * 60_000;

const runs: RunRepository = {
  findRuns: (ids) =>
    prisma.automationExecution.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, createdAt: true, endTime: true } }),
  readArtifacts: async (id) => (await prisma.automationExecution.findUnique({ where: { id }, select: { artifacts: true } }))?.artifacts,
  saveArtifacts: async (id, artifacts) => {
    await prisma.automationExecution.updateMany({ where: { id }, data: { artifacts } });
  },
};

/** One pass shortly after the start, then hourly until the worker shuts down. */
function startCleanup(store: LocalEvidenceStore, days: number, signal: AbortSignal): void {
  let timer: NodeJS.Timeout;
  const pass = async () => {
    try {
      const removed = await cleanUpEvidence(store, runs, days, signal);
      if (removed.length > 0) console.log(`[evidence] Removed the files of ${removed.length} deleted or expired run(s)`);
    } catch (error) {
      if (!signal.aborted) console.error(`[evidence] Cleanup failed: ${(error as Error).message}`);
    }
    if (!signal.aborted) schedule(CLEANUP_INTERVAL_MS);
  };
  const schedule = (delayMs: number) => {
    timer = setTimeout(() => void pass(), delayMs);
    timer.unref();
  };
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  schedule(FIRST_CLEANUP_MS);
}

/** Starts the retention job and returns the collector for the job processor. */
export function startEvidence(signal: AbortSignal): ArtifactCollector {
  const store = new LocalEvidenceStore();
  startCleanup(store, retentionDays(process.env.EVIDENCE_RETENTION_DAYS), signal);
  return createArtifactCollector({ store, readFile: readContainerFile, usesSecrets: (context) => usesSecrets(context) });
}
