import { z } from 'zod';
import { RISK_LEVELS, RISK_STATUSES } from '../services/risks/scoring';

const scale = (label: string) =>
  z.number().int().min(1, `${label} must be at least 1`).max(5, `${label} cannot exceed 5`);

// riskScore / level are NOT accepted from the client: computed server-side.
export const createRiskSchema = z.object({
  title: z.string().trim().min(1, 'Risk title is required'),
  description: z.string().trim().min(1, 'Risk description is required'),
  probability: scale('Probability'),
  impact: scale('Impact'),
  mitigation: z.string().trim().optional(),
});

/** PATCH: omitted fields stay unchanged, null clears an optional field. Workflow rules: services/risks/workflow.ts. */
export const updateRiskSchema = createRiskSchema
  .extend({
    mitigation: z.string().trim().nullable(),
    status: z.enum(RISK_STATUSES),
    residualProbability: scale('Residual probability').nullable(),
    residualImpact: scale('Residual impact').nullable(),
  })
  .partial();

/** "OPEN,MITIGATED" -> ['OPEN', 'MITIGATED'] */
const listOf = <T extends [string, ...string[]]>(values: T | Readonly<T>) =>
  z
    .string()
    .transform((text) => text.split(',').map((item) => item.trim()))
    .pipe(z.array(z.enum(values as T)).min(1))
    .optional();

const scaleParam = z.coerce.number().int().min(1).max(5).optional();

export const riskFilterSchema = z.object({
  level: listOf(RISK_LEVELS),
  status: listOf(RISK_STATUSES),
  moduleId: z.string().trim().min(1).optional(),
  requirementId: z.string().trim().min(1).optional(),
  probability: scaleParam,
  impact: scaleParam,
  q: z.string().trim().max(100).optional(),
});

export const riskSortSchema = z.object({
  sort: z.enum(['score', 'title', 'status', 'requirement', 'createdAt', 'updatedAt']).default('score'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const riskPageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
});

export const listRisksQuerySchema = riskFilterSchema.merge(riskSortSchema).merge(riskPageSchema);

export type CreateRiskInput = z.infer<typeof createRiskSchema>;
export type UpdateRiskInput = z.infer<typeof updateRiskSchema>;
export type RiskFilter = z.infer<typeof riskFilterSchema>;
export type RiskSort = z.infer<typeof riskSortSchema>;
