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
  technique: z.enum(TECHNIQUES, { errorMap: () => ({ message: 'Invalid technique' }) }),
  priority: z.enum(PRIORITIES, { errorMap: () => ({ message: 'Invalid priority' }) }),
  testType: z.enum(TEST_TYPES, { errorMap: () => ({ message: 'Invalid test type' }) }),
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
    .string({ required_error: 'requirementId is required', invalid_type_error: 'requirementId must be a string' })
    .trim()
    .min(1, 'requirementId is required'),
  autoSave: z.boolean({ invalid_type_error: 'autoSave must be true or false' }).default(false),
});

export const saveDraftsSchema = z.object({
  source: z.enum(['AI', 'TEMPLATE'], { errorMap: () => ({ message: 'Invalid source' }) }),
  drafts: z
    .array(draftSchema, { required_error: 'Select at least one draft' })
    .min(1, 'Select at least one draft')
    .max(MAX_DRAFTS, `At most ${MAX_DRAFTS} drafts can be saved at once`),
});

export type SaveDraftsInput = z.infer<typeof saveDraftsSchema>;
