import { z } from 'zod';

export const MAX_BUDGET = 500;

const ids = (what: string) =>
  z
    .array(z.string().trim().min(1))
    .max(1000, `At most 1000 ${what} can be marked as changed`)
    .default([])
    .transform((values) => [...new Set(values)]);

export const selectionSchema = z.object({
  budget: z
    .number({ error: (issue) => (issue.input === undefined ? 'Budget is required' : 'Budget must be a number') })
    .int('Budget must be a whole number')
    .min(1, 'Budget must be at least 1')
    .max(MAX_BUDGET, `Budget cannot exceed ${MAX_BUDGET}`),
  changedModuleIds: ids('modules'),
  changedRequirementIds: ids('requirements'),
});

export const compareQuerySchema = z
  .object({
    base: z.string({ error: 'Choose a base cycle' }).trim().min(1, 'Choose a base cycle'),
    target: z.string({ error: 'Choose a cycle to compare' }).trim().min(1, 'Choose a cycle to compare'),
  })
  .refine(({ base, target }) => base !== target, { path: ['target'], message: 'Choose two different cycles' });

export type SelectionInput = z.infer<typeof selectionSchema>;
