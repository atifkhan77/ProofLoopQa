import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { diffFields, recordAudit } from '../audit.service';
import { isUniqueViolation } from '../../utils/http-error';
import { createWithSequentialId } from '../../utils/sequence';
import type { CreateDefectInput, UpdateDefectInput } from '../../validations/defect.validation';
import { personSelect } from './defect-query';
import { DefectError, invalidField, notFound } from './defect-error';
import { rankSimilar, searchTokens } from './similarity';
import { buildTrends, windowStart } from './trends';
import { ACTIVE_STATUSES, allowedTransitions, canTransition, closedAtAfter, isReopen } from './workflow';

export const DEFECT_ENTITY = 'Defect';
const BUG_PREFIX = 'BUG';
const SIMILAR_CANDIDATES = 200;
const AUDITED_FIELDS = ['title', 'description', 'stepsToReproduce', 'severity', 'status', 'assigneeId'] as const;
const people = { reporter: personSelect, assignee: personSelect } as const;

/** Adds the statuses the workflow allows next, so that clients need no copy of the rules. */
export const withTransitions = <T extends { status: string }>(defect: T) => ({
  ...defect,
  allowedTransitions: allowedTransitions(defect.status),
});

/** Assignee must be an ACTIVE user of the caller's organization (deactivated users cannot be assigned). */
async function assertAssignable(userId: string, organizationId: string): Promise<void> {
  const user = await prisma.user.findFirst({ where: { id: userId, organizationId, deletedAt: null }, select: { id: true } });
  if (!user) throw invalidField('assigneeId', 'Invalid Assignee ID');
}

/** Linked records must belong to the same PROJECT (cf. DATA-07); the assignee to the same organization. */
async function assertLinks(user: AuthUser, projectId: string, data: CreateDefectInput): Promise<void> {
  if (data.testCaseId && !(await prisma.testCase.findFirst({ where: { id: data.testCaseId, projectId }, select: { id: true } }))) {
    throw invalidField('testCaseId', 'Invalid Test Case ID');
  }
  if (data.assigneeId) await assertAssignable(data.assigneeId, user.organizationId);
  if (data.testExecutionId) {
    const execution = await prisma.testExecution.findFirst({
      where: { id: data.testExecutionId, testCycle: { projectId } },
      select: { id: true },
    });
    if (!execution) throw invalidField('testExecutionId', 'Invalid Test Execution ID');
  }
}

async function listGeneratedIds(projectId: string): Promise<string[]> {
  const rows = await prisma.defect.findMany({ where: { projectId, bugId: { startsWith: `${BUG_PREFIX}-` } }, select: { bugId: true } });
  // Numbers beyond 9 digits are typed by hand; counting on from them would lose integer precision.
  return rows.map((row) => row.bugId).filter((bugId) => /^BUG-\d{1,9}$/.test(bugId));
}

const insertDefect = (user: AuthUser, projectId: string, data: CreateDefectInput, bugId: string) =>
  prisma.$transaction(async (tx) => {
    const defect = await tx.defect.create({
      data: {
        bugId,
        title: data.title,
        description: data.description,
        stepsToReproduce: data.stepsToReproduce || null,
        severity: data.severity,
        status: data.status,
        closedAt: closedAtAfter(null, data.status, null, new Date()),
        projectId,
        testCaseId: data.testCaseId || null,
        testExecutionId: data.testExecutionId || null,
        jiraTicketId: data.jiraTicketId || null,
        reporterId: user.id, // always the caller, never taken from the body
        assigneeId: data.assigneeId || null,
      },
      include: people,
    });
    const details = { bugId, title: defect.title, severity: defect.severity, status: defect.status };
    await recordAudit(user, { action: 'defect.created', entityType: DEFECT_ENTITY, entityId: defect.id, projectId, details }, tx);
    return defect;
  });

export async function createDefect(user: AuthUser, projectId: string, data: CreateDefectInput) {
  await assertLinks(user, projectId, data);
  const insert = (bugId: string) => insertDefect(user, projectId, data, bugId);
  try {
    return data.bugId ? await insert(data.bugId) : await createWithSequentialId(BUG_PREFIX, () => listGeneratedIds(projectId), insert);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new DefectError(
      409,
      data.bugId ? 'A defect with this Bug ID already exists in this project' : 'Could not assign a Bug ID. Please try again.',
    );
  }
}

/** Defect in the caller's organization; 404 otherwise. */
export async function requireDefect(defectId: string, organizationId: string, client: Prisma.TransactionClient = prisma) {
  const defect = await client.defect.findFirst({ where: { id: defectId, project: { organizationId } }, include: people });
  if (!defect) throw notFound('Defect');
  return defect;
}

type LockedDefect = Awaited<ReturnType<typeof requireDefect>>;

function assertUpdatable(current: LockedDefect, data: UpdateDefectInput): void {
  if (data.updatedAt && new Date(data.updatedAt).getTime() !== current.updatedAt.getTime()) {
    throw new DefectError(409, 'This defect was changed by someone else. Reload it and apply your changes again.');
  }
  if (data.status && !canTransition(current.status, data.status)) {
    throw invalidField('status', `Status cannot change from ${current.status} to ${data.status}`);
  }
}

export async function updateDefect(user: AuthUser, defectId: string, data: UpdateDefectInput) {
  const before = await requireDefect(defectId, user.organizationId);
  // An unchanged assignee is accepted even if they were deactivated since: edit forms send every field.
  if (data.assigneeId && data.assigneeId !== before.assigneeId) await assertAssignable(data.assigneeId, user.organizationId);

  return prisma.$transaction(async (tx) => {
    // The row lock makes the precondition, the workflow check and the recorded diff race-free.
    await tx.$queryRaw`SELECT 1 FROM "Defect" WHERE "id" = ${defectId} FOR UPDATE`;
    const current = await requireDefect(defectId, user.organizationId, tx);
    assertUpdatable(current, data);

    const next = {
      title: data.title ?? current.title,
      description: data.description ?? current.description,
      // undefined = unchanged; '' = cleared (null, not an empty string)
      stepsToReproduce: data.stepsToReproduce === undefined ? current.stepsToReproduce : data.stepsToReproduce || null,
      severity: data.severity ?? current.severity,
      status: data.status ?? current.status,
      assigneeId: data.assigneeId === undefined ? current.assigneeId : data.assigneeId || null,
    };
    const changes = diffFields<Record<string, unknown>>(current, next, AUDITED_FIELDS);
    if (Object.keys(changes).length === 0) return current;

    const updated = await tx.defect.update({
      where: { id: defectId },
      data: { ...next, closedAt: closedAtAfter(current.status, next.status, current.closedAt, new Date()) },
      include: people,
    });
    const action = isReopen(current.status, next.status) ? 'defect.reopened' : 'defect.updated';
    await recordAudit(user, { action, entityType: DEFECT_ENTITY, entityId: defectId, projectId: current.projectId, details: { changes } }, tx);
    return updated;
  });
}

export async function deleteDefect(user: AuthUser, defectId: string): Promise<void> {
  const { projectId, bugId, title } = await requireDefect(defectId, user.organizationId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.defect.deleteMany({ where: { id: defectId } });
    if (count === 0) throw notFound('Defect'); // deleted by a concurrent request
    await recordAudit(user, { action: 'defect.deleted', entityType: DEFECT_ENTITY, entityId: defectId, projectId, details: { bugId, title } }, tx);
  });
}

/** Active defects that look like the draft. The candidate set is bounded by shared title words and size. */
export async function findSimilarDefects(projectId: string, draft: { title: string; description?: string }) {
  const tokens = searchTokens(draft.title);
  if (tokens.length === 0) return [];
  const candidates = await prisma.defect.findMany({
    where: {
      projectId,
      status: { in: ACTIVE_STATUSES },
      OR: tokens.map((token) => ({ title: { contains: token, mode: 'insensitive' as const } })),
    },
    select: { id: true, bugId: true, title: true, description: true, severity: true, status: true },
    orderBy: { createdAt: 'desc' },
    take: SIMILAR_CANDIDATES,
  });
  return rankSimilar(draft, candidates).map(({ description: _description, ...match }) => match);
}

export async function getDefectTrends(projectId: string, weeks: number) {
  const now = new Date();
  const [defects, reopens] = await Promise.all([
    prisma.defect.findMany({ where: { projectId }, select: { id: true, severity: true, status: true, createdAt: true, closedAt: true } }),
    prisma.auditLog.findMany({
      where: { projectId, action: 'defect.reopened', createdAt: { gte: windowStart(weeks, now) } },
      select: { entityId: true },
    }),
  ]);
  return buildTrends(defects, reopens.map((entry) => entry.entityId), weeks, now);
}
