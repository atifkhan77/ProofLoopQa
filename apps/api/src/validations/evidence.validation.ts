import { z } from 'zod';

const filterId = z.string().trim().min(1).max(100);

/** GET /projects/:id/evidence query. The total goes to X-Total-Count. */
export const listEvidenceQuerySchema = z.object({
  /** Part of the run number, e.g. "RUN-01". */
  q: z.string().trim().max(50).optional(),
  status: z.enum(['PENDING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED'], { error: 'Invalid status' }).optional(),
  automationProjectId: filterId.optional(),
  /** 'none' = runs without an environment. */
  environmentId: filterId.optional(),
  /** 'any' = runs with at least one stored file. */
  artifact: z
    .enum(['any', 'screenshot', 'video', 'trace', 'text'], { error: 'Invalid artifact type' })
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export type ListEvidenceQuery = z.infer<typeof listEvidenceQuerySchema>;
