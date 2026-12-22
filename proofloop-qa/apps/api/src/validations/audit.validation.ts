import { z } from 'zod';

const filterId = z.string().trim().min(1).max(100).optional();
const instant = z
  .string()
  .datetime({ offset: true, message: 'Must be an ISO 8601 date and time' })
  .transform((value) => new Date(value))
  .optional();

/** GET /organization/audit-logs query. The range includes `from` and excludes `to`. */
export const listAuditLogsQuerySchema = z
  .object({
    entityType: filterId,
    userId: filterId,
    projectId: filterId,
    from: instant,
    to: instant,
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  })
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    message: 'The end of the range must be after its start',
    path: ['to'],
  });

export type AuditLogQuery = z.infer<typeof listAuditLogsQuerySchema>;
