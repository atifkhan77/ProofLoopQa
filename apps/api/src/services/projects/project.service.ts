import type { Prisma, Project } from '@proofloop/prisma';
import { prisma } from '../../db';
import { removeQueuedRun } from '../../lib/queue';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { CreateModuleInput, CreateProjectInput, UpdateProjectInput } from '../../validations/project.validation';
import { diffFields, recordAudit } from '../audit.service';

/** A large project cascades through many tables; Prisma's default limit is 5 s. */
const DELETE_TIMEOUT_MS = 60_000;

export function createProjectFor(user: AuthUser, input: CreateProjectInput): Promise<Project> {
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: { name: input.name, description: input.description, organizationId: user.organizationId },
    });
    await recordAudit(user, { action: 'project.created', entityType: 'Project', entityId: project.id, projectId: project.id, details: { name: project.name } }, tx);
    return project;
  });
}

export function createModuleFor(user: AuthUser, projectId: string, input: CreateModuleInput) {
  return prisma.$transaction(async (tx) => {
    const module = await tx.module.create({ data: { name: input.name, description: input.description, projectId } });
    await recordAudit(user, { action: 'module.created', entityType: 'Module', entityId: module.id, projectId, details: { name: module.name } }, tx);
    return module;
  });
}

/** Locks the caller's own project until the transaction ends. False when it does not exist (any more). */
async function lockOwnProject(tx: Prisma.TransactionClient, projectId: string, organizationId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT "id" FROM "Project" WHERE "id" = ${projectId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  return rows.length > 0;
}

/** Null when the project is not the caller's. An update that changes nothing is not audited. */
export function updateProjectFor(user: AuthUser, projectId: string, input: UpdateProjectInput): Promise<Project | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockOwnProject(tx, projectId, user.organizationId))) return null;
    const before = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
    const next = {
      name: input.name ?? before.name,
      description: input.description === undefined ? before.description : input.description || null,
    };
    const changes = diffFields<typeof next>({ name: before.name, description: before.description }, next, ['name', 'description']);
    if (Object.keys(changes).length === 0) return before;
    const after = await tx.project.update({ where: { id: projectId }, data: next });
    await recordAudit(user, { action: 'project.updated', entityType: 'Project', entityId: projectId, projectId, details: { changes } }, tx);
    return after;
  });
}

/** Everything a deletion takes with it, for the confirmation dialog and the audit entry. */
export async function countProjectContent(projectId: string, client: Prisma.TransactionClient = prisma) {
  const where = { projectId };
  const [direct, risks, automationRuns] = await Promise.all([
    client.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        _count: {
          select: {
            modules: true, requirements: true, testCases: true, testCycles: true, defects: true,
            automationProjects: true, apiCollections: true, environments: true, gateEvaluations: true,
          },
        },
      },
    }),
    client.risk.count({ where: { requirement: where } }),
    client.automationExecution.count({ where: { automationProject: where } }),
  ]);
  return { ...direct._count, risks, automationRuns };
}

export type ProjectContent = Awaited<ReturnType<typeof countProjectContent>>;

/** Deletes the project with its content. False when it is not the caller's. */
export async function deleteProjectFor(user: AuthUser, projectId: string): Promise<boolean> {
  const queuedRuns = await prisma.$transaction(
    async (tx) => {
      // The lock also blocks new children, so the audited counts are what was really deleted.
      if (!(await lockOwnProject(tx, projectId, user.organizationId))) return null;
      const { name } = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
      const deleted = await countProjectContent(projectId, tx);
      const queued = await tx.automationExecution.findMany({
        where: { automationProject: { projectId }, status: 'PENDING' },
        select: { id: true },
      });
      await tx.project.delete({ where: { id: projectId } });
      await recordAudit(user, { action: 'project.deleted', entityType: 'Project', entityId: projectId, projectId, details: { name, deleted } }, tx);
      return queued;
    },
    { timeout: DELETE_TIMEOUT_MS },
  );
  if (!queuedRuns) return false;
  await Promise.all(queuedRuns.map((run) => removeQueuedRun(run.id)));
  return true;
}
