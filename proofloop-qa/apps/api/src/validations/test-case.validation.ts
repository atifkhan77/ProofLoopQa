import { z } from 'zod';

export const TEST_CASE_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const TEST_TYPES = ['UI', 'API', 'DATABASE', 'REGRESSION', 'FUNCTIONAL', 'SECURITY'] as const;
export const AUTOMATION_STATUSES = ['MANUAL', 'AUTOMATED', 'IN_PROGRESS'] as const;

export const MAX_BULK_IDS = 200;
export const MAX_TAGS = 20;
const MAX_STEPS = 200;
const MAX_TITLE = 300;
const MAX_TEXT = 10_000;

const longText = (label: string) => z.string().trim().max(MAX_TEXT, `${label} is limited to ${MAX_TEXT} characters`);

// No stepNumber: the server numbers steps 1..n from array order. Any client-sent
// stepNumber is stripped by z.object (unknown keys are dropped).
const testStepSchema = z.object({
  action: longText('Step action').min(1, 'Step action is required'),
  expectedResult: longText('Expected result').min(1, 'Expected result is required'),
});

const priority = z.enum(TEST_CASE_PRIORITIES, { errorMap: () => ({ message: 'Invalid priority' }) });
const testType = z.enum(TEST_TYPES, { errorMap: () => ({ message: 'Invalid test type' }) });
const automationStatus = z.enum(AUTOMATION_STATUSES, { errorMap: () => ({ message: 'Invalid automation status' }) });

// Lowercased so "Smoke" and "smoke" are one tag. No ";" or ",": they separate tags in CSV files and in the UI.
const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Tags cannot be empty')
  .max(30, 'Tags are limited to 30 characters')
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._:/-]*$/u, 'Tags start with a letter or digit and may contain spaces and . _ : / -');

const tagsSchema = z
  .array(tagSchema)
  .max(MAX_TAGS, `A test case can have at most ${MAX_TAGS} tags`)
  .transform((tags) => [...new Set(tags)]);

export const createTestCaseSchema = z.object({
  // Uppercased so 'tc-001' and 'TC-001' collide on @@unique([projectId, tcId]).
  tcId: z.string().trim().toUpperCase().min(1, 'Test Case ID is required').max(50, 'Test Case ID is limited to 50 characters'),
  title: z.string().trim().min(1, 'Title is required').max(MAX_TITLE, `Title is limited to ${MAX_TITLE} characters`),
  description: longText('Description').optional(),
  preconditions: longText('Preconditions').optional(),
  testData: longText('Test data').optional(),
  priority,
  testType,
  automationStatus,
  requirementId: z.string().trim().optional(), // optional: exploratory tests may not map to a requirement
  tags: tagsSchema.optional(),
  steps: z.array(testStepSchema).max(MAX_STEPS, `A test case can have at most ${MAX_STEPS} steps`).optional(),
});

/** One imported test case: a blank ID is allowed, the server assigns it. */
export const importTestCaseSchema = createTestCaseSchema.extend({
  tcId: z.string().trim().toUpperCase().max(50, 'Test Case ID is limited to 50 characters'),
});

/**
 * PATCH body. Omitted field = unchanged, '' clears an optional text or unlinks the requirement,
 * `steps` replaces the whole list. The ID cannot be changed: scripts and reports refer to it.
 */
export const updateTestCaseSchema = createTestCaseSchema
  .omit({ tcId: true })
  .partial()
  .extend({
    // The version the client edited; a different stored value means someone else saved first.
    updatedAt: z
      .string({ required_error: 'updatedAt of the edited version is required' })
      .datetime({ message: 'updatedAt must be an ISO date' })
      .transform((value) => new Date(value)),
  });

const ids = z
  .array(z.string().min(1))
  .min(1, 'Select at least one test case')
  .max(MAX_BULK_IDS, `At most ${MAX_BULK_IDS} test cases can be changed at once`)
  .transform((values) => [...new Set(values)]);
const someTags = tagsSchema.refine((tags) => tags.length > 0, 'Enter at least one tag');

export const bulkTestCaseSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('setPriority'), ids, priority }),
  z.object({ action: z.literal('setAutomationStatus'), ids, automationStatus }),
  z.object({ action: z.literal('addTags'), ids, tags: someTags }),
  z.object({ action: z.literal('removeTags'), ids, tags: someTags }),
  z.object({ action: z.literal('delete'), ids }),
]);

/** Filters shared by the list and the CSV export. */
export const testCaseFilterSchema = z.object({
  q: z.string().trim().max(100).optional(),
  priority: priority.optional(),
  testType: testType.optional(),
  automationStatus: automationStatus.optional(),
  requirementId: z.string().trim().max(100).optional(), // 'none' = test cases without a requirement
  tag: z.string().trim().toLowerCase().max(100).optional(),
});

/** GET /projects/:id/test-cases query. limit omitted = full list. */
export const listTestCasesQuerySchema = testCaseFilterSchema.extend({
  sort: z.enum(['createdAt', 'updatedAt', 'tcId', 'title', 'priority']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
});

export const importQuerySchema = z.object({
  // Anything but an explicit "false" only previews.
  dryRun: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
});

export type CreateTestCaseInput = z.infer<typeof createTestCaseSchema>;
export type ImportTestCaseInput = z.infer<typeof importTestCaseSchema>;
export type UpdateTestCaseInput = z.infer<typeof updateTestCaseSchema>;
export type BulkTestCaseInput = z.infer<typeof bulkTestCaseSchema>;
export type TestCaseFilter = z.infer<typeof testCaseFilterSchema>;
export type ListTestCasesQuery = z.infer<typeof listTestCasesQuerySchema>;
