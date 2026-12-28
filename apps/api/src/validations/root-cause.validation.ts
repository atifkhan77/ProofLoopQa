import { z } from 'zod';

/** POST .../root-cause. The body may be empty: fixed rules only. */
export const analyseSchema = z.object({ useAi: z.boolean().default(false) });

export const clusterQuerySchema = z.object({
  /** How many of the newest finished runs are looked at. */
  runs: z.coerce.number().int().min(1).max(100).default(50),
  automationProjectId: z.string().trim().min(1).max(100).optional(),
});

export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export type ClusterQuery = z.infer<typeof clusterQuerySchema>;
export type PageQuery = z.infer<typeof pageQuerySchema>;
