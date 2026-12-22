import { z } from 'zod';

const percent = z.number().int().min(0).max(100);
const maxDefects = z.number().int().min(0).max(100_000);

/** The two minimums have no default: a client that does not send them must not switch them off. */
export const upsertQualityGateConfigSchema = z.object({
  requireFullCoverage: z.boolean().default(false),
  requireCriticalRiskCoverage: z.boolean().default(true),
  maxActiveCriticalDefects: maxDefects.default(0),
  maxActiveHighDefects: maxDefects.default(2),
  minPassRate: percent.optional(),
  minRequirementCoverage: percent.optional(),
});

export const createEvaluationSchema = z
  .object({
    releaseName: z.string().trim().min(1, 'Release name must not be empty').max(100, 'Release name is too long').optional(),
    notify: z.boolean().default(false),
  })
  .prefault({});

export type UpsertQualityGateConfigInput = z.infer<typeof upsertQualityGateConfigSchema>;
