import { z } from 'zod';

export const roleField = z.enum(['ADMIN', 'QA_LEAD', 'QA_ENGINEER', 'VIEWER'], { error: 'Invalid role' });

export const updateUserRoleSchema = z.object({ role: roleField });

/** GET /organization/users query. Deactivated users are listed only on request (ORG-07). */
export const listUsersQuerySchema = z.object({
  includeDeactivated: z
    .enum(['true', 'false'], { error: 'Must be true or false' })
    .default('false')
    .transform((value) => value === 'true'),
});
