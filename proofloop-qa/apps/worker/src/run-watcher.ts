import { prisma } from '@proofloop/prisma';

const POLL_MS = 1_000;

/**
 * Watches a run while it executes and calls `onLost` once it is no longer ours: cancelled, deleted,
 * or started again by another worker (different startTime). Polling the row covers all three and
 * cannot miss a message. Returns a function that stops the watch.
 */
export function watchRun(executionId: string, startTime: Date, onLost: () => void): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout;
  const check = async () => {
    try {
      const run = await prisma.automationExecution.findUnique({ where: { id: executionId }, select: { status: true, startTime: true } });
      if (stopped) return;
      if (run?.status !== 'RUNNING' || run.startTime?.getTime() !== startTime.getTime()) {
        onLost();
        return;
      }
    } catch (error) {
      // A short database outage must not abort the run; the next poll tries again.
      console.error(`[worker] Could not check run ${executionId}: ${(error as Error).message}`);
    }
    if (!stopped) timer = setTimeout(() => void check(), POLL_MS);
  };
  timer = setTimeout(() => void check(), POLL_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
