import type { ApiCollectionRun, ApiRequest } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { consumeExecution } from './execution-budget';
import { executeRequest, failureRecord, toExecutionData, type ExecutionRecord, type RunEnvironment } from './execution.service';

export const MAX_RUN_REQUESTS = 50;
/** Longer than 50 requests can take; a run still open after this lost its process. */
const STALE_AFTER_MS = 20 * 60_000;

export interface CollectionRunOptions {
  requests: ApiRequest[];
  environment: RunEnvironment | null;
  stopOnFailure: boolean;
}

export const createRun = (user: AuthUser, collectionId: string, environmentId: string | null): Promise<ApiCollectionRun> =>
  prisma.apiCollectionRun.create({ data: { status: 'RUNNING', collectionId, environmentId, triggeredById: user.id } });

async function executeForRun(request: ApiRequest, environment: RunEnvironment | null): Promise<ExecutionRecord> {
  const outcome = await executeRequest(request, environment);
  return outcome.kind === 'completed' ? outcome.record : failureRecord(outcome.message);
}

/** The counters move with every request, so a client polling the run sees its progress. */
async function saveStep(run: ApiCollectionRun, requestId: string, record: ExecutionRecord, createdAt: Date): Promise<void> {
  const passed = record.status === 'PASSED';
  await prisma.$transaction([
    prisma.apiExecution.create({
      data: { ...toExecutionData(requestId, run.environmentId, record), collectionRunId: run.id, createdAt },
    }),
    prisma.apiCollectionRun.update({
      where: { id: run.id },
      data: passed ? { passedCount: { increment: 1 } } : { failedCount: { increment: 1 } },
    }),
  ]);
}

async function runSteps(run: ApiCollectionRun, organizationId: string, options: CollectionRunOptions): Promise<void> {
  let previous = 0;
  for (const [index, request] of options.requests.entries()) {
    // The first request was counted by the rate limiter in front of the route.
    const allowed = index === 0 || (await consumeExecution(organizationId));
    const record = allowed
      ? await executeForRun(request, options.environment)
      : failureRecord("Not sent: your organization's execution rate limit was reached. The run stopped here.");
    // Strictly increasing timestamps keep the results in execution order.
    previous = Math.max(Date.now(), previous + 1);
    await saveStep(run, request.id, record, new Date(previous));
    if (!allowed || (options.stopOnFailure && record.status === 'FAILED')) return;
  }
}

/** updateMany: the run may have been deleted with its collection in the meantime. */
async function finishRun(runId: string, interrupted: boolean): Promise<void> {
  const run = await prisma.apiCollectionRun.findUnique({ where: { id: runId }, select: { failedCount: true } });
  const status = interrupted || !run || run.failedCount > 0 ? 'FAILED' : 'PASSED';
  await prisma.apiCollectionRun.updateMany({ where: { id: runId }, data: { status, finishedAt: new Date() } });
}

/** Runs the requests one after another. Never rejects: it continues after the HTTP response. */
export async function processRun(run: ApiCollectionRun, organizationId: string, options: CollectionRunOptions): Promise<void> {
  let interrupted = false;
  try {
    await runSteps(run, organizationId, options);
  } catch (error) {
    interrupted = true;
    console.error(`[collection-run] run ${run.id} was interrupted: ${(error as Error).message}`);
  }
  try {
    await finishRun(run.id, interrupted);
  } catch (error) {
    console.error(`[collection-run] run ${run.id} could not be closed: ${(error as Error).message}`);
  }
}

/** Closes runs whose process ended before they finished (restart, crash). */
export const closeStaleRuns = (collectionId: string) =>
  prisma.apiCollectionRun.updateMany({
    where: { collectionId, status: 'RUNNING', startedAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } },
    data: { status: 'FAILED', finishedAt: new Date() },
  });
