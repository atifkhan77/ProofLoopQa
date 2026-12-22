import type { Response } from 'express';
import type { Prisma } from '@proofloop/prisma';
import { prisma } from '../db';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { handleError } from '../utils/http-error';
import { listAuditLogsQuerySchema, type AuditLogQuery } from '../validations/audit.validation';

const auditLogSelect = {
  id: true,
  action: true,
  entityType: true,
  entityId: true,
  projectId: true,
  details: true,
  createdAt: true,
  user: { select: { id: true, firstName: true, lastName: true, email: true } },
} as const;

/** Undefined filters are ignored by Prisma. A foreign user or project ID simply matches nothing. */
const auditLogFilter = (organizationId: string, query: AuditLogQuery): Prisma.AuditLogWhereInput => ({
  organizationId,
  entityType: query.entityType,
  userId: query.userId,
  projectId: query.projectId,
  createdAt: { gte: query.from, lt: query.to },
});

export const getAuditLogs = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const query = listAuditLogsQuerySchema.parse(req.query);
    const where = auditLogFilter(req.user!.organizationId, query);
    const [total, entries] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        select: auditLogSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        skip: query.offset,
      }),
    ]);
    res.setHeader('X-Total-Count', String(total));
    res.json(entries);
  } catch (error) {
    handleError(error, res);
  }
};

/** Entity types present in the caller's audit trail, for the filter list. */
export const getAuditEntityTypes = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rows = await prisma.auditLog.groupBy({
      by: ['entityType'],
      where: { organizationId: req.user!.organizationId },
      orderBy: { entityType: 'asc' },
    });
    res.json(rows.map((row) => row.entityType));
  } catch (error) {
    handleError(error, res);
  }
};
