import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { diffFields, recordAudit } from '../audit.service';

interface ModuleRow {
  id: string;
  name: string;
  description: string | null;
  projectId: string;
}

export function updateModule(user: AuthUser, before: ModuleRow, input: { name?: string; description?: string | null }) {
  return prisma.$transaction(async (tx) => {
    const after = await tx.module.update({
      where: { id: before.id },
      data: { name: input.name, description: input.description === undefined ? undefined : input.description || null },
    });
    const changes = diffFields({ name: before.name, description: before.description }, { name: after.name, description: after.description }, ['name', 'description']);
    if (Object.keys(changes).length > 0) {
      await recordAudit(user, { action: 'module.updated', entityType: 'Module', entityId: after.id, projectId: after.projectId, details: { changes } }, tx);
    }
    return after;
  });
}

/** Deletes the module, or returns the number of requirements that block it when `force` is false. */
export function deleteModule(user: AuthUser, module: ModuleRow, force: boolean): Promise<{ blockedBy: number }> {
  return prisma.$transaction(async (tx) => {
    // The lock stops requirements from being added between the count and the cascading delete.
    await tx.$queryRaw`SELECT "id" FROM "Module" WHERE "id" = ${module.id} FOR UPDATE`;
    const requirementCount = await tx.requirement.count({ where: { moduleId: module.id } });
    if (requirementCount > 0 && !force) return { blockedBy: requirementCount };
    await tx.module.deleteMany({ where: { id: module.id } });
    await recordAudit(
      user,
      { action: 'module.deleted', entityType: 'Module', entityId: module.id, projectId: module.projectId, details: { name: module.name, deletedRequirements: requirementCount } },
      tx,
    );
    return { blockedBy: 0 };
  });
}
