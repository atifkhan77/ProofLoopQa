import { z } from 'zod';

const MAX_BYTES = 72; // bcrypt ignores the rest

/**
 * Mirrors apps/api/src/services/access/password-policy.ts for new passwords. The API also
 * rejects common passwords and the user's own email address.
 */
export const newPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((password) => new TextEncoder().encode(password).length <= MAX_BYTES, {
    message: `Password must be at most ${MAX_BYTES} characters (accented letters and emoji count more than once)`,
  });
