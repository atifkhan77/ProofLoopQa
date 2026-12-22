import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { createWithSequentialId } from '../../utils/sequence';
import {
  TEST_CASE_PRIORITIES,
  TEST_TYPES,
  type CreateTestCaseInput,
  type UpdateTestCaseInput,
} from '../../validations/test-case.validation';
import { diffFields, recordAudit } from '../audit.service';
import { TestCaseError, invalidField } from './errors';
import { lintProject, type LintHint } from './lint';
import { withUsage } from './list.service';

const HISTORY_LIMIT = 100;
const LINT_LIMIT = 2000;
const TITLE_LIMIT = 300;
const COPY_SUFFIX = ' (copy)';

const orderedSteps = { orderBy: { stepNumber: 'asc' } } as const;
const detailInclude = {
  steps: orderedSteps,
  requirement: { select: { reqId: true, title: true } },
  _count: { select: { steps: true, testExecutions: true, generatedScripts: true, defects: true } },
} as const;

const notFound = () => new TestCaseError(404, 'Test case not found');

type StepInput = { action: string; expectedResult: string };

/** Sequential 1..n from array order: no gaps, no duplicates. */
export const numberSteps = (steps: readonly StepInput[]) =>
  steps.map(({ action, expectedResult }, index) => ({ stepNumber: index + 1, action, expectedResult }));

const toDetail = (row: Prisma.TestCaseGetPayload<{ include: typeof detailInclude }>) => withUsage(row);

const ownTestCase = (user: AuthUser, id: string) => ({ id, project: { organizationId: user.organizationId } });

/** A requirement must belong to the test case's own project (DATA-07). */
async function assertRequirement(requirementId: string, projectId: string): Promise<void> {
  const requirement = await prisma.requirement.findFirst({ where: { id: requirementId, projectId }, select: { id: true } });
  if (!requirement) throw invalidField('requirementId', 'Invalid requirement ID for this project');
}

export async function createTestCase(user: AuthUser, projectId: string, data: CreateTestCaseInput) {
  if (data.requirementId) await assertRequirement(data.requirementId, projectId);
  const { steps = [], ...fields } = data;
  return prisma.$transaction(async (tx) => {
    const created = await tx.testCase.create({
      data: {
        ...fields,
        description: fields.description || null,
        preconditions: fields.preconditions || null,
        testData: fields.testData || null,
        requirementId: fields.requirementId || null,
        projectId,
        steps: { create: numberSteps(steps) },
      },
      include: { steps: orderedSteps },
    });
    await recordAudit(user, auditEntry('created', created), tx);
    return created;
  });
}

const auditEntry = (verb: string, row: { id: string; tcId: string; title: string; projectId: string }, details = {}) => ({
  action: `test_case.${verb}`,
  entityType: 'TestCase',
  entityId: row.id,
  projectId: row.projectId,
  details: { tcId: row.tcId, title: row.title, ...details },
});

export async function getTestCase(user: AuthUser, id: string) {
  const testCase = await prisma.testCase.findFirst({ where: ownTestCase(user, id), include: detailInclude });
  if (!testCase) throw notFound();
  return toDetail(testCase);
}

/** undefined = unchanged, '' = cleared. */
const clearable = (value: string | undefined) => (value === undefined ? undefined : value || null);

const AUDITED_FIELDS = ['title', 'description', 'preconditions', 'testData', 'priority', 'testType', 'automationStatus', 'requirementId', 'tags', 'steps'] as const;
const auditView = <T extends { steps: StepInput[] }>(row: T) => ({
  ...row,
  steps: row.steps.map(({ action, expectedResult }) => ({ action, expectedResult })),
});

export async function updateTestCase(user: AuthUser, id: string, data: UpdateTestCaseInput) {
  const { steps, updatedAt: version, ...fields } = data;
  const before = await prisma.testCase.findFirst({ where: ownTestCase(user, id), include: { steps: orderedSteps } });
  if (!before) throw notFound();
  if (fields.requirementId) await assertRequirement(fields.requirementId, before.projectId);

  return prisma.$transaction(async (tx) => {
    // The version is part of the WHERE clause, so of two concurrent saves only one can match.
    const { count } = await tx.testCase.updateMany({
      where: { id, updatedAt: version },
      data: {
        ...fields,
        description: clearable(fields.description),
        preconditions: clearable(fields.preconditions),
        testData: clearable(fields.testData),
        requirementId: clearable(fields.requirementId),
        // Always later than the old version, even for two saves within one millisecond.
        updatedAt: new Date(Math.max(Date.now(), version.getTime() + 1)),
      },
    });
    if (!count) throw new TestCaseError(409, 'This test case was changed by someone else. Reload it and apply your changes again.');
    if (steps) {
      await tx.testStep.deleteMany({ where: { testCaseId: id } });
      await tx.testStep.createMany({ data: numberSteps(steps).map((step) => ({ ...step, testCaseId: id })) });
    }
    const after = await tx.testCase.findUniqueOrThrow({ where: { id }, include: detailInclude });
    const changes = diffFields(auditView(before) as Record<string, unknown>, auditView(after), AUDITED_FIELDS);
    await recordAudit(user, auditEntry('updated', after, { changes }), tx);
    return toDetail(after);
  });
}

/** Executions and generated scripts go with the test case (cascade); defects stay and are unlinked. */
export async function deleteTestCase(user: AuthUser, id: string): Promise<void> {
  const testCase = await getTestCase(user, id);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.testCase.deleteMany({ where: { id } });
    if (!count) throw notFound();
    await recordAudit(user, auditEntry('deleted', testCase, { removed: testCase.usage }), tx);
  });
}

/** Stored values can predate today's enums; a copy must not spread them. */
const knownOr = (allowed: readonly string[], value: string, fallback: string) => (allowed.includes(value) ? value : fallback);

export async function duplicateTestCase(user: AuthUser, id: string) {
  const source = await getTestCase(user, id);
  const listIds = async () =>
    (await prisma.testCase.findMany({ where: { projectId: source.projectId }, select: { tcId: true } })).map(({ tcId }) => tcId);

  return createWithSequentialId('TC', listIds, (tcId) =>
    prisma.$transaction(async (tx) => {
      const copy = await tx.testCase.create({
        data: {
          tcId,
          title: source.title.slice(0, TITLE_LIMIT - COPY_SUFFIX.length) + COPY_SUFFIX,
          description: source.description,
          preconditions: source.preconditions,
          testData: source.testData,
          priority: knownOr(TEST_CASE_PRIORITIES, source.priority, 'MEDIUM'),
          testType: knownOr(TEST_TYPES, source.testType, 'FUNCTIONAL'),
          automationStatus: 'MANUAL', // scripts are not copied, so the copy is not automated
          tags: source.tags,
          projectId: source.projectId,
          requirementId: source.requirementId,
          steps: { create: numberSteps(source.steps) },
        },
        include: detailInclude,
      });
      await recordAudit(user, auditEntry('created', copy, { copiedFrom: source.tcId }), tx);
      return toDetail(copy);
    }),
  );
}

/** Latest results in all test cycles, plus defects linked directly or through one of those results. */
export async function getHistory(user: AuthUser, id: string) {
  await getTestCase(user, id);
  const finished = { testCaseId: id, status: { not: 'PENDING' } };
  const latestFirst = [{ executedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }] satisfies Prisma.TestExecutionOrderByWithRelationInput[];
  const include = {
    testCycle: { select: { id: true, cycleId: true, name: true, status: true } },
    executedBy: { select: { id: true, firstName: true, lastName: true } },
  };
  const [executions, totalExecutions, lastResult, defects] = await Promise.all([
    prisma.testExecution.findMany({ where: { testCaseId: id }, include, orderBy: latestFirst, take: HISTORY_LIMIT }),
    prisma.testExecution.count({ where: { testCaseId: id } }),
    prisma.testExecution.findFirst({ where: finished, select: { status: true, executedAt: true }, orderBy: latestFirst }),
    prisma.defect.findMany({
      where: { OR: [{ testCaseId: id }, { testExecution: { testCaseId: id } }] },
      select: { id: true, bugId: true, title: true, severity: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return { lastResult, executions, totalExecutions, defects };
}

async function lintCases(projectId: string) {
  const testCases = await prisma.testCase.findMany({
    where: { projectId },
    select: { id: true, tcId: true, title: true, requirementId: true, steps: { ...orderedSteps, select: { stepNumber: true, action: true, expectedResult: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: LINT_LIMIT, // newest first; bounds the work of one request
  });
  return { testCases, hints: lintProject(testCases) };
}

export async function lintProjectTestCases(projectId: string) {
  const { testCases, hints } = await lintCases(projectId);
  return {
    analyzed: testCases.length,
    results: testCases.flatMap(({ id, tcId, title }) => {
      const found = hints.get(id);
      return found ? [{ testCaseId: id, tcId, title, hints: found }] : [];
    }),
  };
}

export async function lintOne(user: AuthUser, id: string): Promise<{ hints: LintHint[] }> {
  const { projectId } = await getTestCase(user, id);
  const { hints } = await lintCases(projectId);
  return { hints: hints.get(id) ?? [] };
}
