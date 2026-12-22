import type { AutomationExecution, AutomationProject, Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import { enqueueRun, removeQueuedRun } from '../../lib/queue';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { isUniqueViolation } from '../../utils/http-error';
import { createWithSequentialId } from '../../utils/sequence';
import { recordAudit } from '../audit.service';
import { AutomationError, invalidField, notFound } from './http';

const CANCELLABLE = ['PENDING', 'RUNNING'];
const environmentName = { projectEnvironment: { select: { name: true } } } as const;

export interface RunRequest {
  environmentId?: string;
  trigger: 'MANUAL' | 'SCHEDULED' | 'CI_CD';
}

export interface RunFilters {
  status?: string[];
  trigger?: string;
  /** 'none' selects runs without an environment. */
  environmentId?: string;
  limit: number;
  offset: number;
}

/**
 * The environment must belong to the SAME project. Without this check a caller could attach
 * another organization's environment, and an unknown ID would answer 500 (foreign key violation).
 */
async function assertOwnEnvironment(environmentId: string, projectId: string): Promise<void> {
  const environment = await prisma.projectEnvironment.findFirst({ where: { id: environmentId, projectId }, select: { id: true } });
  if (!environment) throw invalidField('environmentId', 'Invalid environment for this project');
}

/** The worker runs the repository's tests and/or the APPROVED scripts: without both, a run cannot pass. */
async function assertSomethingToRun(automationProject: AutomationProject): Promise<void> {
  if (automationProject.repository) return;
  const approved = await prisma.generatedScript.count({ where: { automationProjectId: automationProject.id, status: 'APPROVED' } });
  if (approved === 0) throw new AutomationError(400, 'Nothing to run: add a repository or approve at least one generated script');
}

async function createRun(user: AuthUser, automationProject: AutomationProject, request: RunRequest): Promise<AutomationExecution> {
  const { id: automationProjectId, projectId } = automationProject;
  const listExisting = async () =>
    (await prisma.automationExecution.findMany({ where: { automationProjectId }, select: { runId: true } })).map((run) => run.runId);
  const create = (runId: string) =>
    prisma.$transaction(async (tx) => {
      const run = await tx.automationExecution.create({
        data: { runId, status: 'PENDING', trigger: request.trigger, environmentId: request.environmentId || null, automationProjectId },
      });
      const details = { runId, trigger: run.trigger, environmentId: run.environmentId, automationProject: automationProject.name };
      await recordAudit(user, { action: 'automation_run.triggered', entityType: 'AutomationExecution', entityId: run.id, projectId, details }, tx);
      return run;
    });
  try {
    return await createWithSequentialId('RUN', listExisting, create);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AutomationError(503, 'Could not allocate a run ID, please retry');
    throw error;
  }
}

/** Creates a run and hands it to apps/worker. */
export async function triggerRun(user: AuthUser, automationProject: AutomationProject, request: RunRequest): Promise<AutomationExecution> {
  if (request.environmentId) await assertOwnEnvironment(request.environmentId, automationProject.projectId);
  await assertSomethingToRun(automationProject);
  const run = await createRun(user, automationProject, request);
  try {
    await enqueueRun(run.id);
  } catch (error) {
    // Redis unavailable: the caller is told to retry, so this run must not start later on its own.
    console.error(`[queue] Failed to enqueue ${run.runId} (${run.id}): ${(error as Error).message}`);
    await prisma.automationExecution.update({ where: { id: run.id }, data: { status: 'CANCELLED', endTime: new Date() } });
    throw new AutomationError(503, 'Execution queue is unavailable, please retry');
  }
  return run;
}

/** Newest first. `logs`, `results` (up to ~64 KB each) and the stored analysis are omitted: fetch them per run. */
export async function listRuns(automationProjectId: string, filters: RunFilters) {
  const where: Prisma.AutomationExecutionWhereInput = {
    automationProjectId,
    status: filters.status ? { in: filters.status } : undefined,
    trigger: filters.trigger,
    environmentId: filters.environmentId === 'none' ? null : filters.environmentId,
  };
  const [total, items] = await Promise.all([
    prisma.automationExecution.count({ where }),
    prisma.automationExecution.findMany({
      where,
      include: environmentName,
      omit: { logs: true, results: true, rootCauseAnalysis: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: filters.limit,
      skip: filters.offset,
    }),
  ]);
  return { total, items };
}

/** One run with its console log and per-test results. */
export async function getRun(user: AuthUser, id: string) {
  const run = await prisma.automationExecution.findFirst({
    where: { id, automationProject: { project: { organizationId: user.organizationId } } },
    include: environmentName,
  });
  if (!run) throw notFound('Execution');
  return run;
}

/**
 * Cancels a run that has not finished. The status change is the signal: a queued run is skipped by
 * the worker, and a running one is stopped within about a second.
 */
export async function cancelRun(user: AuthUser, id: string) {
  const run = await prisma.automationExecution.findFirst({
    where: { id, automationProject: { project: { organizationId: user.organizationId } } },
    select: { runId: true, automationProject: { select: { projectId: true } } },
  });
  if (!run) throw notFound('Execution');

  await prisma.$transaction(async (tx) => {
    // Read inside the transaction only for the audit entry; the guarded update decides.
    const current = await tx.automationExecution.findUnique({ where: { id }, select: { status: true } });
    const { count } = await tx.automationExecution.updateMany({
      where: { id, status: { in: CANCELLABLE } },
      data: { status: 'CANCELLED', endTime: new Date() },
    });
    if (count === 0) throw new AutomationError(409, `${run.runId} has already finished and cannot be cancelled`);
    const details = { runId: run.runId, previousStatus: current?.status };
    await recordAudit(user, { action: 'automation_run.cancelled', entityType: 'AutomationExecution', entityId: id, projectId: run.automationProject.projectId, details }, tx);
  });
  await removeQueuedRun(id);
  return getRun(user, id);
}
