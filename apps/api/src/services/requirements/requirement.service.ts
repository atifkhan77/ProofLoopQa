import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { RequirementInput, RequirementListQuery, RequirementUpdate } from '../../validations/requirement.validation';
import { diffFields, recordAudit } from '../audit.service';
import { MAX_CRITERIA, planCriteriaSync } from './criteria-sync';
import { checkTransition, statusAfterEdit, type RequirementStatus } from './status-workflow';

type Tx = Prisma.TransactionClient;

/** Expected failure that the controller answers with `httpStatus`. */
export class RequirementError extends Error {
  constructor(
    readonly httpStatus: 400 | 403 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const NOT_FOUND = 'Requirement not found';
const criteriaInOrder = {
  select: { id: true, description: true, createdAt: true },
  orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
};

const detailInclude = {
  module: { select: { id: true, name: true } },
  acceptanceCriteria: criteriaInOrder,
  risks: { select: { id: true, title: true, level: true, riskScore: true }, orderBy: { riskScore: 'desc' as const } },
  testCases: { select: { id: true, tcId: true, title: true }, orderBy: { tcId: 'asc' as const } },
  _count: { select: { testCases: true, risks: true, acceptanceCriteria: true } },
};

/** Criteria have no position column: distinct creation times keep them in the order they were entered. */
const criteriaRows = (descriptions: readonly string[]) => {
  const start = Date.now();
  return descriptions.map((description, index) => ({ description, createdAt: new Date(start + index) }));
};

export const findOwnModule = (moduleId: string, organizationId: string) =>
  prisma.module.findFirst({ where: { id: moduleId, project: { organizationId } } });

export const getRequirementDetail = (id: string, organizationId: string) =>
  prisma.requirement.findFirst({ where: { id, project: { organizationId } }, include: detailInclude });

export function createRequirement(user: AuthUser, module: { id: string; projectId: string }, input: RequirementInput) {
  const { acceptanceCriteria, ...fields } = input;
  return prisma.$transaction(async (tx) => {
    const requirement = await tx.requirement.create({
      data: {
        ...fields,
        moduleId: module.id,
        projectId: module.projectId,
        acceptanceCriteria: { create: criteriaRows(acceptanceCriteria.map((item) => item.description)) },
      },
      include: { acceptanceCriteria: criteriaInOrder },
    });
    await audit(tx, user, 'requirement.created', requirement, { title: requirement.title, criteria: acceptanceCriteria.length });
    return requirement;
  });
}

const listInclude = {
  module: { select: { id: true, name: true } },
  _count: { select: { testCases: true, risks: true } },
} as const;

function listWhere(scope: { projectId: string } | { moduleId: string }, query: RequirementListQuery): Prisma.RequirementWhereInput {
  const where: Prisma.RequirementWhereInput = { status: query.status, priority: query.priority, moduleId: query.moduleId, ...scope };
  if (query.q) {
    where.OR = (['reqId', 'title', 'description'] as const).map((field) => ({ [field]: { contains: query.q, mode: 'insensitive' } }));
  }
  return where;
}

/** A module's requirements, newest first. `total` counts all matches, not only the returned page. */
export async function listModuleRequirements(moduleId: string, query: RequirementListQuery) {
  const where = listWhere({ moduleId }, query);
  const [total, rows] = await Promise.all([
    prisma.requirement.count({ where }),
    prisma.requirement.findMany({
      where,
      include: listInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
      skip: query.offset,
    }),
  ]);
  return { total, rows };
}

/** A page of a project's requirements with everything the directory shows. */
export async function listProjectRequirements(projectId: string, query: RequirementListQuery) {
  const where = listWhere({ projectId }, query);
  const [total, rows] = await Promise.all([
    prisma.requirement.count({ where }),
    prisma.requirement.findMany({ where, include: listInclude, orderBy: { reqId: 'asc' }, take: query.limit, skip: query.offset }),
  ]);
  return { total, rows };
}

/** Minimal list for pickers in other modules. */
export const listRequirementOptions = (projectId: string, query: RequirementListQuery) =>
  prisma.requirement.findMany({
    where: listWhere({ projectId }, query),
    select: { id: true, reqId: true, title: true },
    orderBy: { reqId: 'asc' },
    skip: query.offset,
  });

/**
 * Loads a requirement and locks its row until the transaction ends, so that an edit and an approval
 * at the same time cannot leave unreviewed text APPROVED.
 */
async function lockRequirement(tx: Tx, id: string, organizationId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Requirement" WHERE "id" = ${id} FOR UPDATE`;
  const requirement = await tx.requirement.findFirst({
    where: { id, project: { organizationId } },
    include: { acceptanceCriteria: criteriaInOrder, _count: { select: { testCases: true, risks: true } } },
  });
  if (!requirement) throw new RequirementError(404, NOT_FOUND);
  return requirement;
}

export async function updateRequirement(user: AuthUser, id: string, input: RequirementUpdate) {
  const { acceptanceCriteria, ...fields } = input;
  await prisma.$transaction(async (tx) => {
    const before = await lockRequirement(tx, id, user.organizationId);
    const criteriaChanged = acceptanceCriteria ? await syncCriteria(tx, before, acceptanceCriteria) : false;
    const after = { ...before, ...withoutUndefined(fields) };
    const changes = diffFields(before, after, ['title', 'description', 'priority', 'businessCriticality']);
    const contentChanged = criteriaChanged || 'title' in changes || 'description' in changes;
    if (!contentChanged && Object.keys(changes).length === 0) return;

    const status = statusAfterEdit(before.status, contentChanged);
    await tx.requirement.update({ where: { id }, data: { ...fields, status } });
    await audit(tx, user, 'requirement.updated', before, { changes, criteriaChanged, ...statusChange(before.status, status) });
  });
}

const withoutUndefined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as { [K in keyof T]: NonNullable<T[K]> };

const statusChange = (from: string, to: string) => (from === to ? {} : { status: { from, to } });

type LockedRequirement = Awaited<ReturnType<typeof lockRequirement>>;

/** Makes the stored criteria equal to `wanted`; returns whether anything changed. */
async function syncCriteria(tx: Tx, requirement: LockedRequirement, wanted: NonNullable<RequirementUpdate['acceptanceCriteria']>) {
  const plan = planCriteriaSync(requirement.acceptanceCriteria, wanted);
  if (plan.unknownIds.length > 0) throw new RequirementError(400, 'An acceptance criterion no longer exists. Reload and try again.');

  if (plan.removeIds.length > 0) await tx.acceptanceCriteria.deleteMany({ where: { id: { in: plan.removeIds } } });
  for (const { id, description } of plan.edits) await tx.acceptanceCriteria.update({ where: { id }, data: { description } });
  if (plan.additions.length > 0) {
    await tx.acceptanceCriteria.createMany({ data: criteriaRows(plan.additions).map((row) => ({ ...row, requirementId: requirement.id })) });
  }
  return plan.removeIds.length + plan.edits.length + plan.additions.length > 0;
}

export async function changeRequirementStatus(user: AuthUser, id: string, to: RequirementStatus) {
  await prisma.$transaction(async (tx) => {
    const requirement = await lockRequirement(tx, id, user.organizationId);
    const result = checkTransition(requirement.status, to, user.role);
    if (!result.allowed) throw new RequirementError(result.httpStatus, result.reason);
    await tx.requirement.update({ where: { id }, data: { status: to } });
    await audit(tx, user, 'requirement.status_changed', requirement, statusChange(requirement.status, to));
  });
}

/** Deletes a requirement with its risks and criteria; its test cases stay, unlinked (schema.prisma). */
export async function deleteRequirement(user: AuthUser, id: string) {
  await prisma.$transaction(async (tx) => {
    const requirement = await lockRequirement(tx, id, user.organizationId);
    await tx.requirement.delete({ where: { id } });
    await audit(tx, user, 'requirement.deleted', requirement, {
      title: requirement.title,
      deletedRisks: requirement._count.risks,
      deletedCriteria: requirement.acceptanceCriteria.length,
      unlinkedTestCases: requirement._count.testCases,
    });
  });
}

/** Adds, edits (`criterionId`) or removes (`description` null) one criterion. Returns it, or null when removed. */
export function changeCriterion(user: AuthUser, id: string, change: { criterionId?: string; description: string | null }) {
  return prisma.$transaction(async (tx) => {
    const requirement = await lockRequirement(tx, id, user.organizationId);
    const existing = requirement.acceptanceCriteria.find((item) => item.id === change.criterionId);
    if (change.criterionId && !existing) throw new RequirementError(404, 'Acceptance criterion not found');
    if (existing && existing.description === change.description) return existing;

    const result = await writeCriterion(tx, requirement, existing?.id, change.description);
    const status = statusAfterEdit(requirement.status, true);
    // Also touches updatedAt: the criteria are part of the requirement.
    await tx.requirement.update({ where: { id }, data: { status, updatedAt: new Date() } });
    await audit(tx, user, 'requirement.updated', requirement, {
      criterion: { from: existing?.description ?? null, to: change.description },
      ...statusChange(requirement.status, status),
    });
    return result;
  });
}

async function writeCriterion(tx: Tx, requirement: LockedRequirement, criterionId: string | undefined, description: string | null) {
  const { select } = criteriaInOrder;
  if (criterionId && description === null) {
    await tx.acceptanceCriteria.delete({ where: { id: criterionId } });
    return null;
  }
  if (criterionId) return tx.acceptanceCriteria.update({ where: { id: criterionId }, data: { description: description! }, select });
  if (requirement.acceptanceCriteria.length >= MAX_CRITERIA) {
    throw new RequirementError(409, `At most ${MAX_CRITERIA} acceptance criteria are allowed`);
  }
  return tx.acceptanceCriteria.create({ data: { description: description!, requirementId: requirement.id }, select });
}

const audit = (
  tx: Tx,
  user: AuthUser,
  action: string,
  requirement: { id: string; reqId: string; projectId: string },
  details: Record<string, unknown>,
) =>
  recordAudit(
    user,
    { action, entityType: 'Requirement', entityId: requirement.id, projectId: requirement.projectId, details: { reqId: requirement.reqId, ...details } },
    tx,
  );
