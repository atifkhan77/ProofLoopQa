import type { Prisma, TestCycle } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { BulkRecordInput, RecordExecutionInput } from '../../validations/test-cycle.validation';
import { recordAudit } from '../audit.service';
import { assertOpen, assertTestCases, cycleAudit, findOwnCycle, lockCycle } from './cycle.service';
import { CycleError, notFound } from './errors';
import { startsCycle } from './workflow';

const resultInclude = {
  executedBy: { select: { id: true, firstName: true, lastName: true } },
  testCase: { select: { id: true, tcId: true, title: true, priority: true, testType: true } },
  defects: { select: { id: true, bugId: true, title: true, status: true, severity: true } },
} satisfies Prisma.TestExecutionInclude;

type ExecutionRow = Prisma.TestExecutionGetPayload<{ include: { testCase: { select: { tcId: true } } } }>;
type Result = Pick<RecordExecutionInput, 'status' | 'notes'>;

/** Test cases already in the cycle keep their result and are reported, not added again. */
export async function addTestCases(user: AuthUser, cycleId: string, testCaseIds: string[]) {
  const { projectId } = await findOwnCycle(user, cycleId);
  await assertTestCases(testCaseIds, projectId);
  return prisma.$transaction(async (tx) => {
    const cycle = await lockCycle(tx, user, cycleId);
    assertOpen(cycle);
    const { count } = await tx.testExecution.createMany({
      data: testCaseIds.map((testCaseId) => ({ testCycleId: cycleId, testCaseId, status: 'PENDING' })),
      skipDuplicates: true,
    });
    if (count > 0) await recordAudit(user, cycleAudit('test_cases_added', cycle, { count }), tx);
    return { addedCount: count, alreadyPresentCount: testCaseIds.length - count };
  });
}

/** Removes the test case and its result from this cycle; the test case itself is untouched. */
export async function removeTestCase(user: AuthUser, cycleId: string, testCaseId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const cycle = await lockCycle(tx, user, cycleId);
    assertOpen(cycle);
    const execution = await tx.testExecution.findUnique({
      where: { testCycleId_testCaseId: { testCycleId: cycleId, testCaseId } },
      include: { testCase: { select: { tcId: true } } },
    });
    if (!execution) throw notFound('Test case in this cycle');
    await tx.testExecution.delete({ where: { id: execution.id } });
    const details = { tcId: execution.testCase.tcId, removedResult: execution.status };
    await recordAudit(user, cycleAudit('test_case_removed', cycle, details), tx);
  });
}

async function writeResult(tx: Prisma.TransactionClient, user: AuthUser, cycle: TestCycle, before: ExecutionRow, result: Result) {
  const isReset = result.status === 'PENDING';
  const updated = await tx.testExecution.update({
    where: { id: before.id },
    data: {
      status: result.status,
      notes: result.notes === '' ? null : result.notes,
      // A reset row has not been executed, so nobody executed it.
      executedById: isReset ? null : user.id,
      executedAt: isReset ? null : new Date(),
      // Always later than the old version, even for two saves within one millisecond.
      updatedAt: new Date(Math.max(Date.now(), before.updatedAt.getTime() + 1)),
    },
    include: resultInclude,
  });
  await recordAudit(
    user,
    {
      action: 'test_execution.recorded',
      entityType: 'TestExecution',
      entityId: before.id,
      projectId: cycle.projectId,
      details: { cycleId: cycle.cycleId, tcId: before.testCase.tcId, from: before.status, to: result.status },
    },
    tx,
  );
  return updated;
}

async function startCycle(tx: Prisma.TransactionClient, user: AuthUser, cycle: TestCycle, result: string): Promise<void> {
  if (!startsCycle(cycle.status, result)) return;
  await tx.testCycle.update({ where: { id: cycle.id }, data: { status: 'IN_PROGRESS' } });
  const changes = { status: { from: cycle.status, to: 'IN_PROGRESS' } };
  await recordAudit(user, cycleAudit('status_changed', cycle, { changes, trigger: 'first result' }), tx);
}

const isStale = (row: ExecutionRow, version: Date | undefined) => version !== undefined && version.getTime() !== row.updatedAt.getTime();

function assertCurrent(rows: readonly ExecutionRow[], versions: ReadonlyMap<string, Date | undefined>): void {
  const stale = rows.filter((row) => isStale(row, versions.get(row.id)));
  if (stale.length === 0) return;
  const names = stale.slice(0, 5).map((row) => row.testCase.tcId).join(', ');
  throw new CycleError(
    409,
    `Someone else changed the result of ${names}${stale.length > 5 ? ' and others' : ''}. Reload the cycle to see it. Nothing was saved.`,
    { conflicts: stale.map(({ id, status, updatedAt }) => ({ id, status, updatedAt })) },
  );
}

export async function recordResult(user: AuthUser, executionId: string, input: RecordExecutionInput) {
  const own = await prisma.testExecution.findFirst({
    where: { id: executionId, testCycle: { project: { organizationId: user.organizationId } } },
    select: { testCycleId: true },
  });
  if (!own) throw notFound('Test execution');
  const { updated } = await recordAll(user, own.testCycleId, { ...input, executions: [{ id: executionId, updatedAt: input.updatedAt }] });
  return updated[0];
}

/** One result for several test cases of a cycle. All or nothing. */
export async function recordAll(user: AuthUser, cycleId: string, input: BulkRecordInput) {
  const versions = new Map(input.executions.map(({ id, updatedAt }) => [id, updatedAt]));
  return prisma.$transaction(
    async (tx) => {
      // The lock also serialises recorders of this cycle, so the version check below cannot race.
      const cycle = await lockCycle(tx, user, cycleId);
      assertOpen(cycle);
      const rows = await tx.testExecution.findMany({
        where: { testCycleId: cycleId, id: { in: [...versions.keys()] } },
        include: { testCase: { select: { tcId: true } } },
      });
      if (rows.length !== versions.size) {
        throw new CycleError(404, 'Some of the selected test cases are no longer in this cycle. Nothing was saved.');
      }
      assertCurrent(rows, versions);
      const updated = [];
      for (const row of rows) updated.push(await writeResult(tx, user, cycle, row, input));
      await startCycle(tx, user, cycle, input.status);
      return { updated };
    },
    { timeout: 20_000 },
  );
}
