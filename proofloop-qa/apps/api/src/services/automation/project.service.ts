import type { AutomationProject } from '@proofloop/prisma';
import { prisma } from '../../db';
import { removeQueuedRun } from '../../lib/queue';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { findOwnProject } from '../../utils/access';
import { isUniqueViolation } from '../../utils/http-error';
import { diffFields, recordAudit } from '../audit.service';
import { AutomationError, notFound } from './http';

const EDITABLE_FIELDS = ['name', 'description', 'repository', 'branch'] as const;

export interface AutomationProjectInput {
  name: string;
  description?: string;
  repository?: string;
  branch?: string;
}

/** '' clears an optional field; undefined leaves it unchanged. */
const optional = (value: string | undefined) => (value === undefined ? undefined : value || null);

const toData = (input: Partial<AutomationProjectInput>) => ({
  name: input.name,
  description: optional(input.description),
  repository: optional(input.repository),
  branch: optional(input.branch),
});

function rethrowDuplicate(error: unknown): never {
  if (isUniqueViolation(error)) throw new AutomationError(409, 'An automation project with this name already exists');
  throw error;
}

/** Automation project of the caller's organization; foreign and unknown IDs both answer 404. */
export async function requireAutomationProject(user: AuthUser, id: string): Promise<AutomationProject> {
  const found = await prisma.automationProject.findFirst({ where: { id, project: { organizationId: user.organizationId } } });
  if (!found) throw notFound('Automation project');
  return found;
}

export async function listAutomationProjects(user: AuthUser, projectId: string) {
  const project = await findOwnProject(projectId, user.organizationId);
  if (!project) throw notFound('Project');
  return prisma.automationProject.findMany({
    where: { projectId: project.id },
    include: { _count: { select: { executions: true, scripts: true } } },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createAutomationProject(user: AuthUser, projectId: string, input: AutomationProjectInput) {
  const project = await findOwnProject(projectId, user.organizationId);
  if (!project) throw notFound('Project');
  return prisma
    .$transaction(async (tx) => {
      const created = await tx.automationProject.create({ data: { ...toData(input), name: input.name, projectId: project.id } });
      const details = { name: created.name, repository: created.repository };
      await recordAudit(user, { action: 'automation_project.created', entityType: 'AutomationProject', entityId: created.id, projectId: project.id, details }, tx);
      return created;
    })
    .catch(rethrowDuplicate);
}

export async function updateAutomationProject(user: AuthUser, id: string, input: Partial<AutomationProjectInput>) {
  const before = await requireAutomationProject(user, id);
  return prisma
    .$transaction(async (tx) => {
      const updated = await tx.automationProject.update({ where: { id }, data: toData(input) });
      const changes = diffFields(before, updated, EDITABLE_FIELDS);
      if (Object.keys(changes).length > 0) {
        await recordAudit(user, { action: 'automation_project.updated', entityType: 'AutomationProject', entityId: id, projectId: updated.projectId, details: { changes } }, tx);
      }
      return updated;
    })
    .catch(rethrowDuplicate);
}

/** Deletes the project with its runs and scripts. A worker notices the deleted run and stops its sandbox. */
export async function deleteAutomationProject(user: AuthUser, id: string): Promise<void> {
  const project = await requireAutomationProject(user, id);
  const pending = await prisma.automationExecution.findMany({ where: { automationProjectId: id, status: 'PENDING' }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    await tx.automationProject.delete({ where: { id } });
    await recordAudit(user, { action: 'automation_project.deleted', entityType: 'AutomationProject', entityId: id, projectId: project.projectId, details: { name: project.name } }, tx);
  });
  await Promise.all(pending.map((run) => removeQueuedRun(run.id)));
}
