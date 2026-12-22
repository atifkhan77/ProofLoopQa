import { z } from 'zod';
import { PRIORITIES, TECHNIQUES, TEST_TYPES } from '../services/ai/types';

const MAX_DRAFTS = 25;

// PostgreSQL text cannot store NUL; without this it would fail as a 500.
const text = (max: number) =>
  z
    .string()
    .max(max, `Must be at most ${max} characters`)
    .transform((value) => value.replaceAll('\0', '').trim());
const requiredText = (max: number, message: string) => text(max).refine((value) => value.length > 0, message);

/** One reviewed or model-written test case. Used for both the model's answer and the save request. */
export const draftSchema = z.object({
  title: requiredText(200, 'Title is required'),
  description: text(4000).default(''),
  preconditions: text(2000).default(''),
  technique: z.enum(TECHNIQUES, { error: 'Invalid technique' }),
  priority: z.enum(PRIORITIES, { error: 'Invalid priority' }),
  testType: z.enum(TEST_TYPES, { error: 'Invalid test type' }),
  steps: z
    .array(
      z.object({
        action: requiredText(2000, 'Step action is required'),
        expectedResult: requiredText(2000, 'Expected result is required'),
      }),
    )
    .min(1, 'At least one step is required')
    .max(30, 'At most 30 steps are allowed'),
});

export const generateTestCasesSchema = z.object({
  requirementId: z
    .string({ error: (issue) => (issue.input === undefined ? 'requirementId is required' : 'requirementId must be a string') })
    .trim()
    .min(1, 'requirementId is required'),
  autoSave: z.boolean({ error: 'autoSave must be true or false' }).default(false),
});

export const saveDraftsSchema = z.object({
  source: z.enum(['AI', 'TEMPLATE'], { error: 'Invalid source' }),
  drafts: z
    .array(draftSchema, { error: 'Select at least one draft' })
    .min(1, 'Select at least one draft')
    .max(MAX_DRAFTS, `At most ${MAX_DRAFTS} drafts can be saved at once`),
});

export type SaveDraftsInput = z.infer<typeof saveDraftsSchema>;
