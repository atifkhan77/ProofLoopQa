import type { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { findOwnProject } from '../../utils/access';
import type { ClusterQuery, PageQuery } from '../../validations/root-cause.validation';
import { clusterFailures, digestRun, type RunDigest } from './clusters';
import { compareRuns } from './comparison';
import { notFound, RootCauseError } from './http';

const MAX_CLUSTERS = 50;
/** Results and logs of a run take up to about 1 MB, so only a few runs are in memory at a time. */
const RUN_BATCH = 5;

async function requireProject(user: AuthUser, projectId: string): Promise<void> {
  if (!(await findOwnProject(projectId, user.organizationId))) throw notFound('Project');
}

/** Failed runs of all automation projects of a project, newest first, without logs and results. */
export async function listFailedRuns(user: AuthUser, projectId: string, page: PageQuery) {
  await requireProject(user, projectId);
  const where: Prisma.AutomationExecutionWhereInput = { status: 'FAILED', automationProject: { projectId } };
  const [total, items] = await Promise.all([
    prisma.automationExecution.count({ where }),
    prisma.automationExecution.findMany({
      where,
      select: {
        id: true,
        runId: true,
        status: true,
        trigger: true,
        passedCount: true,
        failedCount: true,
        createdAt: true,
        rootCauseHypothesis: true,
        automationProject: { select: { id: true, name: true } },
        projectEnvironment: { select: { name: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit,
      skip: page.offset,
    }),
  ]);
  return { total, items };
}

async function loadDigests(ids: readonly string[]): Promise<RunDigest[]> {
  const digests: RunDigest[] = [];
  for (let start = 0; start < ids.length; start += RUN_BATCH) {
    const runs = await prisma.automationExecution.findMany({
      where: { id: { in: ids.slice(start, start + RUN_BATCH) } },
      select: {
        id: true,
        runId: true,
        status: true,
        createdAt: true,
        environmentId: true,
        results: true,
        logs: true,
        rootCauseHypothesis: true,
        automationProject: { select: { id: true, name: true } },
      },
    });
    digests.push(...runs.map(digestRun));
  }
  return digests.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.executionId.localeCompare(b.executionId));
}

/** Failure clusters over the newest finished runs of a project. Computed on read, nothing is stored. */
export async function getClusters(user: AuthUser, projectId: string, query: ClusterQuery) {
  await requireProject(user, projectId);
  const newest = await prisma.automationExecution.findMany({
    where: { status: { in: ['PASSED', 'FAILED'] }, automationProject: { projectId, id: query.automationProjectId } },
    select: { id: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.runs,
  });
  const digests = await loadDigests(newest.map((run) => run.id));
  const clusters = clusterFailures(digests);
  return {
    analysedRuns: digests.length,
    failedRuns: digests.filter((run) => run.failures.length > 0).length,
    totalClusters: clusters.length,
    clusters: clusters.slice(0, MAX_CLUSTERS),
  };
}

const comparable = {
  id: true,
  runId: true,
  status: true,
  createdAt: true,
  startTime: true,
  endTime: true,
  environmentId: true,
  automationProjectId: true,
  results: true,
  projectEnvironment: { select: { name: true } },
} as const;

/** A failed run next to the last passing run before it, of the same automation project. */
export async function compareWithLastPass(user: AuthUser, executionId: string) {
  const run = await prisma.automationExecution.findFirst({
    where: { id: executionId, automationProject: { project: { organizationId: user.organizationId } } },
    select: comparable,
  });
  if (!run) throw notFound('Execution');
  if (run.status !== 'FAILED') throw new RootCauseError(409, `Only failed runs can be compared; ${run.runId} is ${run.status}`);
  const baseline = await prisma.automationExecution.findFirst({
    where: { automationProjectId: run.automationProjectId, status: 'PASSED', createdAt: { lt: run.createdAt } },
    select: comparable,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return compareRuns(run, baseline);
}
