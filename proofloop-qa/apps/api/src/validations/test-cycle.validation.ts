import { z } from 'zod';
import { TEST_CYCLE_STATUSES } from '../services/test-cycles/workflow';

export { TEST_CYCLE_STATUSES };
export const TEST_EXECUTION_STATUSES = ['PENDING', 'PASSED', 'FAILED', 'SKIPPED', 'BLOCKED'] as const;

const MAX_CASES = 5000;
export const MAX_BULK_RESULTS = 200;

const name = z.string().trim().min(1, 'Cycle name is required').max(200, 'Cycle name is limited to 200 characters');
const description = z.string().trim().max(2000, 'Description is limited to 2000 characters');
const notes = z.string().trim().max(10_000, 'Notes are limited to 10000 characters').optional();
const cycleStatus = z.enum(TEST_CYCLE_STATUSES, { errorMap: () => ({ message: 'Invalid cycle status' }) });
const executionStatus = z.enum(TEST_EXECUTION_STATUSES, { errorMap: () => ({ message: 'Invalid execution status' }) });

/** The version the client saw; a different stored value means someone else recorded a result since. */
const version = z
  .string()
  .datetime({ message: 'updatedAt must be an ISO date' })
  .transform((value) => new Date(value));

/** A repeated ID means the same test case, not an error. */
const testCaseIds = (message: string) =>
  z
    .array(z.string().trim().min(1))
    .min(1, message)
    .max(MAX_CASES, `At most ${MAX_CASES} test cases fit in one request`)
    .transform((ids) => [...new Set(ids)]);

export const createTestCycleSchema = z.object({
  name,
  description: description.optional(),
  environmentId: z.string().trim().optional(),
  testCaseIds: testCaseIds('Select at least one test case for this cycle'),
});

/** Omitted = unchanged, '' clears description or environment. */
export const updateTestCycleSchema = z.object({
  name: name.optional(),
  description: description.optional(),
  status: cycleStatus.optional(),
  environmentId: z.string().trim().optional(),
});

export const copyTestCycleSchema = z.object({ name: name.optional() });

export const addTestCasesToCycleSchema = z.object({ testCaseIds: testCaseIds('Select at least one test case to add') });

/** `updatedAt` is optional so that existing API clients keep working; the web client always sends it. */
export const recordExecutionSchema = z.object({ status: executionStatus, notes, updatedAt: version.optional() });

export const bulkRecordSchema = z.object({
  status: executionStatus,
  notes,
  executions: z
    .array(z.object({ id: z.string().min(1), updatedAt: version.optional() }))
    .min(1, 'Select at least one test case')
    .max(MAX_BULK_RESULTS, `At most ${MAX_BULK_RESULTS} results can be recorded at once`)
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length, 'A test case is listed twice'),
});

/** GET /projects/:id/test-cycles query. limit omitted = full list. */
export const listTestCyclesQuerySchema = z.object({
  status: cycleStatus.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateTestCycleInput = z.infer<typeof createTestCycleSchema>;
export type UpdateTestCycleInput = z.infer<typeof updateTestCycleSchema>;
export type RecordExecutionInput = z.infer<typeof recordExecutionSchema>;
export type BulkRecordInput = z.infer<typeof bulkRecordSchema>;
export type ListTestCyclesQuery = z.infer<typeof listTestCyclesQuerySchema>;
