import { DelayedError, type Job } from 'bullmq';
import { prisma, type Prisma } from '@proofloop/prisma';
import type { ExecutionJobData } from './queue';
import { watchRun } from './run-watcher';
import type { ArtifactCollector } from './sandbox/artifacts';
import type { SandboxInput, SandboxResult } from './sandbox/sandbox';
import { decryptVariables } from './secrets';

export interface ProcessorDeps {
  scope: string;
  runInSandbox: (input: SandboxInput) => Promise<SandboxResult>;
  collectArtifacts: ArtifactCollector;
  notifyRunFailed: (executionId: string) => Promise<void>;
  /** Aborted when this worker shuts down. */
  shutdown: AbortSignal;
}

/** One start of one run. Every write is guarded by it, so a stale attempt cannot change the row. */
interface Attempt {
  executionId: string;
  startTime: Date;
}

const ownedBy = (attempt: Attempt, status = 'RUNNING') => ({ id: attempt.executionId, startTime: attempt.startTime, status });

/**
 * Only PENDING (or RUNNING, when BullMQ re-delivers a stalled job) may start. A run that was
 * CANCELLED, already finished, or deleted with its organization is skipped, not resurrected.
 */
async function claimRun(executionId: string): Promise<Attempt | null> {
  const startTime = new Date();
  const { count } = await prisma.automationExecution.updateMany({
    where: { id: executionId, status: { in: ['PENDING', 'RUNNING'] } },
    data: { status: 'RUNNING', startTime },
  });
  return count > 0 ? { executionId, startTime } : null;
}

/**
 * Reads the configuration at run time (not from the job): repository and branch may have changed
 * since the job was queued, and scripts must be APPROVED at execution time.
 */
async function loadSandboxInput(executionId: string) {
  const { automationProject, projectEnvironment } = await prisma.automationExecution.findUniqueOrThrow({
    where: { id: executionId },
    include: {
      automationProject: { include: { scripts: { where: { status: 'APPROVED' }, select: { fileName: true, code: true } } } },
      projectEnvironment: { include: { variables: { select: { key: true, value: true, isSecret: true } } } },
    },
  });
  return {
    executionId,
    repository: automationProject.repository,
    branch: automationProject.branch,
    scripts: automationProject.scripts,
    baseUrl: projectEnvironment?.baseUrl ?? null,
    variables: decryptVariables(projectEnvironment?.variables ?? []),
  };
}

async function saveResult(attempt: Attempt, { results, artifacts, ...outcome }: SandboxResult): Promise<boolean> {
  const { count } = await prisma.automationExecution.updateMany({
    where: ownedBy(attempt),
    data: {
      ...outcome,
      endTime: new Date(),
      results: results as unknown as Prisma.InputJsonValue,
      ...(artifacts === null ? {} : { artifacts }),
    },
  });
  return count > 0;
}

async function failRun(attempt: Attempt, message: string): Promise<void> {
  await prisma.automationExecution
    .updateMany({ where: ownedBy(attempt), data: { status: 'FAILED', endTime: new Date(), logs: `[runner] ${message}` } })
    .catch((error: Error) => console.error(`[worker] Could not mark run ${attempt.executionId} FAILED: ${error.message}`));
}

/** Shutdown: hands the run back to the queue, so another worker (or this one, restarted) runs it again. */
async function handBack(job: Job<ExecutionJobData>, attempt: Attempt, token: string | undefined): Promise<never> {
  await prisma.automationExecution.updateMany({ where: ownedBy(attempt), data: { status: 'PENDING', startTime: null } });
  await job.moveToDelayed(Date.now(), token);
  throw new DelayedError();
}

/** Keeps the output produced before a cancellation; the CANCELLED status itself is never touched. */
async function keepPartialLog(attempt: Attempt, logs: string): Promise<void> {
  await prisma.automationExecution.updateMany({ where: ownedBy(attempt, 'CANCELLED'), data: { logs } });
}

export function createJobProcessor(deps: ProcessorDeps) {
  const active = new Set<string>();

  const runAttempt = async (attempt: Attempt): Promise<SandboxResult> => {
    const lost = new AbortController();
    const stopWatching = watchRun(attempt.executionId, attempt.startTime, () => lost.abort());
    try {
      return await deps.runInSandbox({
        ...(await loadSandboxInput(attempt.executionId)),
        scope: deps.scope,
        signal: AbortSignal.any([lost.signal, deps.shutdown]),
        collectArtifacts: deps.collectArtifacts,
      });
    } finally {
      stopWatching();
    }
  };

  const process = async (job: Job<ExecutionJobData>, token?: string): Promise<void> => {
    const { executionId } = job.data;
    const attempt = await claimRun(executionId);
    if (!attempt) {
      console.log(`[worker] Run ${executionId} skipped: deleted, cancelled or already finished`);
      return;
    }
    active.add(executionId);
    try {
      console.log(`[worker] Run ${executionId} started`);
      const result = await runAttempt(attempt);
      if (result.status === 'ABORTED') {
        if (deps.shutdown.aborted) await handBack(job, attempt, token);
        await keepPartialLog(attempt, result.logs);
        console.log(`[worker] Run ${executionId} stopped: cancelled or deleted`);
        return;
      }
      if (!(await saveResult(attempt, result))) {
        console.log(`[worker] Run ${executionId} changed while running; result discarded`);
        return;
      }
      console.log(`[worker] Run ${executionId} finished: ${result.status}`);
      if (result.status === 'FAILED') await deps.notifyRunFailed(executionId);
    } catch (error) {
      if (!(error instanceof DelayedError)) await failRun(attempt, (error as Error).message);
      throw error;
    } finally {
      active.delete(executionId);
    }
  };

  return { process, isActive: (executionId: string) => active.has(executionId) };
}
