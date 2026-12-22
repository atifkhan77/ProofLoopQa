import { z } from 'zod';

const scale = (label: string) =>
  z
    .number({ invalid_type_error: `${label} is required` })
    .int('Must be a whole number')
    .min(1, `${label} must be at least 1`)
    .max(5, `${label} cannot exceed 5`);

/**
 * Mirrors the field rules of apps/api/src/validations/risk.validation.ts. Workflow rules (what a
 * status needs, who may accept) stay in the API; its message is shown in the form.
 */
export const riskFormSchema = z.object({
  title: z.string().trim().min(1, 'Risk title is required'),
  description: z.string().trim().min(1, 'Risk description is required'),
  // valueAsNumber on the inputs: empty -> NaN, which z.number() rejects.
  probability: scale('Probability'),
  impact: scale('Impact'),
  mitigation: z.string().trim(),
});

export const createRiskFormSchema = riskFormSchema.extend({
  requirementId: z.string().min(1, 'Please select a requirement'),
});

export const editRiskFormSchema = riskFormSchema.extend({
  status: z.enum(['OPEN', 'MITIGATED', 'ACCEPTED', 'CLOSED']),
  residualProbability: scale('Residual probability').nullable(),
  residualImpact: scale('Residual impact').nullable(),
});

export type CreateRiskForm = z.infer<typeof createRiskFormSchema>;
export type EditRiskForm = z.infer<typeof editRiskFormSchema>;

/** Optional number input: empty -> null. */
export const toNullableNumber = (value: unknown): number | null =>
  value === '' || value === null || value === undefined ? null : Number(value);
