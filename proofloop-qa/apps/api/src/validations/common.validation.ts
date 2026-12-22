import { z } from 'zod';

/** ?limit&offset for history lists; the total goes to X-Total-Count. */
export const pagingSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const safeUrlSchema = z
  .string()
  .trim()
  .max(2048, 'URL is too long')
  .refine(
    (val) => {
      if (!val) return true; // Allow empty string if the field is optional/nullable
      try {
        const url = new URL(val);
        return ['http:', 'https:'].includes(url.protocol);
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid HTTP or HTTPS URL' },
  );
