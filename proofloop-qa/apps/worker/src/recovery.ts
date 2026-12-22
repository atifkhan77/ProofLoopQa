import type { Queue } from 'bullmq';
import { prisma } from '@proofloop/prisma';
import { jobOptions, type ExecutionJobData } from './queue';

/** Rows changed more recently than this are left alone: their job may be about to be added. */
export const RECOVERY_GRACE_MS = 60_000;

export const LOST_RUN_REASON =
  '[runner] Run lost: the worker stopped before it reported a result and the job is no longer in the queue. Start a new run.';

const LIVE_JOB_STATES = new Set(['active', 'waiting', 'waiting-children', 'delayed', 'prioritized', 'paused']);

export interface RunSnapshot {
  status: string;
  /** Milliseconds since the row last changed. */
  idleMs: number;
  /** BullMQ job state; "unknown" when Redis has no such job. */
  jobState: string;
  /** This process is executing the run, whatever Redis says (it may have lost its data). */
  isActiveHere: boolean;
}

export type RecoveryAction = 'none' | 'requeue' | 'fail';

/**
 * What to do with a run that Postgres considers unfinished. An active job whose worker died counts
 * as live: BullMQ detects the expired lock and delivers it again (or fails it, which is then seen here).
 */
export function decideRecovery(run: RunSnapshot): RecoveryAction {
  if (run.isActiveHere || run.idleMs < RECOVERY_GRACE_MS || LIVE_JOB_STATES.has(run.jobState)) return 'none';
  if (run.status === 'PENDING') return 'requeue';
  if (run.status === 'RUNNING') return 'fail';
  return 'none';
}

/** Adds the job again. A finished job with the same ID would make BullMQ ignore the add. */
async function requeue(queue: Queue<ExecutionJobData>, executionId: string): Promise<void> {
  await queue.remove(executionId);
  await queue.add('execute-run', { executionId }, jobOptions(executionId));
}

/** Guarded by status and start time, so a result written in the meantime always wins. */
async function failLostRun(executionId: string, startTime: Date | null): Promise<boolean> {
  const { count } = await prisma.automationExecution.updateMany({
    where: { id: executionId, status: 'RUNNING', startTime },
    data: { status: 'FAILED', endTime: new Date(), logs: LOST_RUN_REASON },
  });
  return count > 0;
}

/** Brings Postgres and the queue back in line. Safe to run on several workers at the same time. */
export async function reconcileRuns(
  queue: Queue<ExecutionJobData>,
  isActiveHere: (executionId: string) => boolean,
): Promise<{ requeued: number; failed: number }> {
  const runs = await prisma.automationExecution.findMany({
    where: { status: { in: ['PENDING', 'RUNNING'] } },
    select: { id: true, status: true, startTime: true, updatedAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const summary = { requeued: 0, failed: 0 };
  for (const run of runs) {
    const action = decideRecovery({
      status: run.status,
      idleMs: Date.now() - run.updatedAt.getTime(),
      jobState: await queue.getJobState(run.id),
      isActiveHere: isActiveHere(run.id),
    });
    if (action === 'requeue') {
      await requeue(queue, run.id);
      summary.requeued++;
    } else if (action === 'fail' && (await failLostRun(run.id, run.startTime))) {
      summary.failed++;
    }
  }
  return summary;
}
