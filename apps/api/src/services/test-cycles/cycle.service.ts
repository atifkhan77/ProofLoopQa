import type { Prisma, TestCycle } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { isUniqueViolation } from '../../utils/http-error';
import { createWithSequentialId } from '../../utils/sequence';
import type { CreateTestCycleInput, ListTestCyclesQuery, UpdateTestCycleInput } from '../../validations/test-cycle.validation';
import { diffFields, recordAudit } from '../audit.service';
import { CycleError, invalidField, notFound } from './errors';
import { countStatuses, cycleStats } from './stats';
import { allowedTransitions, canTransition, isOpen, TEST_CYCLE_STATUSES } from './workflow';

const MAX_NAME = 200;
const AUDITED_FIELDS = ['name', 'description', 'status', 'environmentId'] as const;
const environmentName = { environment: { select: { id: true, name: true } } } as const;

const detailInclude = {
  project: { select: { id: true, name: true } },
  environment: { select: { id: true, name: true, baseUrl: true } },
  executions: {
    include: {
      executedBy: { select: { id: true, firstName: true, lastName: true } },
      testCase: {
        select: {
          id: true,
          tcId: true,
          title: true,
          description: true,
          priority: true,
          testType: true,
          preconditions: true,
          testData: true,
          steps: {
            orderBy: { stepNumber: 'asc' },
            select: { id: true, stepNumber: true, action: true, expectedResult: true },
          },
        },
      },
      defects: { select: { id: true, bugId: true, title: true, severity: true, status: true, jiraTicketId: true } },
    },
    orderBy: { testCase: { tcId: 'asc' } },
  },
} satisfies Prisma.TestCycleInclude;

const ownCycle = (user: AuthUser, id: string): Prisma.TestCycleWhereInput => ({
  id,
  project: { organizationId: user.organizationId },
});

export async function findOwnCycle(user: AuthUser, id: string): Promise<TestCycle> {
  const cycle = await prisma.testCycle.findFirst({ where: ownCycle(user, id) });
  if (!cycle) throw notFound('Test cycle');
  return cycle;
}

/**
 * Reads a cycle under a row lock. Everything that depends on the cycle's status goes through here,
 * so a result cannot slip in while another request completes the cycle.
 */
export async function lockCycle(tx: Prisma.TransactionClient, user: AuthUser, id: string): Promise<TestCycle> {
  await tx.$queryRaw`SELECT "id" FROM "TestCycle" WHERE "id" = ${id} FOR UPDATE`;
  const cycle = await tx.testCycle.findFirst({ where: ownCycle(user, id) });
  if (!cycle) throw notFound('Test cycle');
  return cycle;
}

export function assertOpen(cycle: TestCycle): void {
  if (isOpen(cycle.status)) return;
  throw new CycleError(409, `${cycle.cycleId} is ${cycle.status}. Reopen the cycle to change its results or test cases.`);
}

export const cycleAudit = (verb: string, cycle: TestCycle, details: Record<string, unknown> = {}) => ({
  action: `test_cycle.${verb}`,
  entityType: 'TestCycle',
  entityId: cycle.id,
  projectId: cycle.projectId,
  details: { cycleId: cycle.cycleId, name: cycle.name, ...details },
});

async function assertEnvironment(environmentId: string, projectId: string): Promise<void> {
  const environment = await prisma.projectEnvironment.findFirst({ where: { id: environmentId, projectId }, select: { id: true } });
  if (!environment) throw invalidField('environmentId', 'Invalid environment');
}

/** All or nothing: an unknown or foreign ID rejects the request instead of being dropped silently. */
export async function assertTestCases(testCaseIds: readonly string[], projectId: string): Promise<void> {
  const found = await prisma.testCase.count({ where: { id: { in: [...testCaseIds] }, projectId } });
  if (found !== testCaseIds.length) {
    throw invalidField('testCaseIds', 'One or more test cases do not belong to this project');
  }
}

export async function listCycles(projectId: string, { status, limit, offset }: ListTestCyclesQuery) {
  const where = { projectId, status };
  const [cycles, total] = await Promise.all([
    prisma.testCycle.findMany({
      where,
      include: environmentName,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(limit === undefined ? {} : { take: limit, skip: offset }),
    }),
    limit === undefined ? null : prisma.testCycle.count({ where }),
  ]);
  // With a page, only its cycles are counted; without one, the whole project is.
  const scope = limit === undefined ? { testCycle: where } : { testCycleId: { in: cycles.map(({ id }) => id) } };
  const groups = await prisma.testExecution.groupBy({ by: ['testCycleId', 'status'], where: scope, _count: { _all: true } });
  const counts = new Map<string, Record<string, number>>();
  for (const group of groups) {
    counts.set(group.testCycleId, { ...counts.get(group.testCycleId), [group.status]: group._count._all });
  }
  return { cycles: cycles.map((cycle) => ({ ...cycle, stats: cycleStats(counts.get(cycle.id) ?? {}) })), total };
}

export async function summarizeCycles(projectId: string) {
  const groups = await prisma.testCycle.groupBy({ by: ['status'], where: { projectId }, _count: { _all: true } });
  const countOf = (status: string) => groups.find((group) => group.status === status)?._count._all ?? 0;
  return {
    total: groups.reduce((sum, group) => sum + group._count._all, 0),
    byStatus: Object.fromEntries(TEST_CYCLE_STATUSES.map((status) => [status, countOf(status)])),
  };
}

export async function getCycle(user: AuthUser, id: string) {
  const cycle = await prisma.testCycle.findFirst({ where: ownCycle(user, id), include: detailInclude });
  if (!cycle) throw notFound('Test cycle');
  return { ...cycle, stats: cycleStats(countStatuses(cycle.executions)), allowedTransitions: allowedTransitions(cycle.status) };
}

interface NewCycle {
  name: string;
  description?: string | null;
  environmentId?: string | null;
  testCaseIds: string[];
}

async function insertCycle(user: AuthUser, projectId: string, data: NewCycle, origin: Record<string, unknown> = {}) {
  const listIds = async () =>
    (await prisma.testCycle.findMany({ where: { projectId }, select: { cycleId: true } })).map(({ cycleId }) => cycleId);
  const create = (cycleId: string) =>
    prisma.$transaction(async (tx) => {
      const cycle = await tx.testCycle.create({
        data: {
          cycleId,
          name: data.name,
          description: data.description || null,
          environmentId: data.environmentId || null,
          projectId,
          status: 'PLANNED',
        },
        include: environmentName,
      });
      await tx.testExecution.createMany({
        data: data.testCaseIds.map((testCaseId) => ({ testCycleId: cycle.id, testCaseId, status: 'PENDING' })),
      });
      await recordAudit(user, cycleAudit('created', cycle, { testCases: data.testCaseIds.length, ...origin }), tx);
      return { ...cycle, stats: cycleStats({ PENDING: data.testCaseIds.length }) };
    });
  try {
    return await createWithSequentialId('CYC', listIds, create);
  } catch (error) {
    if (isUniqueViolation(error)) throw new CycleError(503, 'Could not allocate a cycle ID, please retry');
    throw error;
  }
}

export async function createCycle(user: AuthUser, projectId: string, data: CreateTestCycleInput) {
  if (data.environmentId) await assertEnvironment(data.environmentId, projectId);
  await assertTestCases(data.testCaseIds, projectId);
  return insertCycle(user, projectId, data);
}

/** undefined = unchanged, '' = cleared. */
const clearable = (value: string | undefined) => (value === undefined ? undefined : value || null);

export async function updateCycle(user: AuthUser, id: string, data: UpdateTestCycleInput) {
  const { projectId } = await findOwnCycle(user, id);
  if (data.environmentId) await assertEnvironment(data.environmentId, projectId);

  return prisma.$transaction(async (tx) => {
    const before = await lockCycle(tx, user, id);
    if (data.status && !canTransition(before.status, data.status)) {
      throw new CycleError(409, `A test cycle cannot move from ${before.status} to ${data.status}`);
    }
    const after = await tx.testCycle.update({
      where: { id },
      data: {
        name: data.name,
        description: clearable(data.description),
        status: data.status,
        environmentId: clearable(data.environmentId),
      },
      include: environmentName,
    });
    const changes = diffFields<Record<string, unknown>>({ ...before }, { ...after }, AUDITED_FIELDS);
    if (Object.keys(changes).length > 0) {
      const pending = changes.status ? await tx.testExecution.count({ where: { testCycleId: id, status: 'PENDING' } }) : undefined;
      await recordAudit(user, cycleAudit(changes.status ? 'status_changed' : 'updated', after, { changes, pending }), tx);
    }
    return { ...after, allowedTransitions: allowedTransitions(after.status) };
  });
}

/** Its results go with the cycle; defects logged from them stay and are unlinked. */
export async function deleteCycle(user: AuthUser, id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const cycle = await lockCycle(tx, user, id);
    const executions = await tx.testExecution.findMany({ where: { testCycleId: id }, select: { status: true } });
    await tx.testCycle.delete({ where: { id } });
    await recordAudit(user, cycleAudit('deleted', cycle, { status: cycle.status, results: countStatuses(executions) }), tx);
  });
}

const withSuffix = (name: string, suffix: string) => name.slice(0, MAX_NAME - suffix.length) + suffix;

/** New PLANNED cycle with the same test cases (or only the failed ones), all PENDING. No result is copied. */
export async function copyCycle(user: AuthUser, id: string, scope: 'ALL' | 'FAILED', name?: string) {
  const source = await findOwnCycle(user, id);
  const executions = await prisma.testExecution.findMany({
    where: { testCycleId: id, status: scope === 'FAILED' ? 'FAILED' : undefined },
    select: { testCaseId: true },
  });
  if (executions.length === 0) {
    throw new CycleError(409, scope === 'FAILED' ? `${source.cycleId} has no failed test cases to run again` : `${source.cycleId} has no test cases to copy`);
  }
  const isRerun = scope === 'FAILED';
  return insertCycle(
    user,
    source.projectId,
    {
      name: name ?? withSuffix(source.name, isRerun ? ' (re-run)' : ' (copy)'),
      description: isRerun ? `Re-run of the failed test cases of ${source.cycleId}` : source.description,
      environmentId: source.environmentId,
      testCaseIds: executions.map(({ testCaseId }) => testCaseId),
    },
    { [isRerun ? 'rerunOf' : 'clonedFrom']: source.cycleId },
  );
}
