import { prisma } from '../db';

/** Project in the caller's organization, or null (answer 404: do not reveal other tenants' IDs). */
export const findOwnProject = (projectId: string, organizationId: string) =>
  prisma.project.findFirst({ where: { id: projectId, organizationId } });
