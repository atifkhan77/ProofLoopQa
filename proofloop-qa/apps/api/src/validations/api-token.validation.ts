import { z } from 'zod';
import { roleField } from './organization.validation';

export const createApiTokenSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be at most 100 characters'),
  role: roleField,
  /** null or omitted: the token does not expire. */
  expiresInDays: z
    .number({ invalid_type_error: 'Expiry must be a number of days' })
    .int('Expiry must be a whole number of days')
    .min(1, 'Expiry must be at least 1 day')
    .max(365, 'Expiry must be at most 365 days')
    .nullish(),
});
