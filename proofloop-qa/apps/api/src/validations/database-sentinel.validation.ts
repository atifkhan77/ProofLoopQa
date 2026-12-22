import { z } from 'zod';
import { connectionStringError } from '../services/database-sentinel/connection';
import { EXPECTATIONS, expectedValueError } from '../services/database-sentinel/expectations';
import { guardQuery } from '../services/database-sentinel/query-guard';

const connectionString = z
  .string()
  .trim()
  .max(2048)
  .superRefine((value, ctx) => {
    const problem = value === '' ? null : connectionStringError(value);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
  });

/** '' or null removes the connection. */
export const connectionSchema = z.object({ connectionString: z.union([connectionString, z.null()]).optional() });

/** Without a connection string, the saved connection is tested. */
export const testConnectionSchema = z.object({
  connectionString: connectionString.refine((value) => value !== '', 'Enter a connection string').optional(),
});

export const querySchema = z.object({
  query: z.string().trim().min(1, 'SQL query string is required').max(20_000),
});

const checkFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  description: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((value) => value || null),
  query: querySchema.shape.query,
  expectation: z.enum(EXPECTATIONS),
  expected: z
    .string()
    .max(1000)
    .nullish()
    .transform((value) => value ?? null),
});

export const checkSchema = checkFields
  .superRefine((check, ctx) => {
    const guard = guardQuery(check.query);
    const queryProblem = guard.ok ? guard.isExplain && 'EXPLAIN cannot be used in a check' : `Query rejected: ${guard.reason}`;
    if (queryProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['query'], message: queryProblem });
    const expectedProblem = expectedValueError(check.expectation, check.expected);
    if (expectedProblem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expected'], message: expectedProblem });
  })
  // A value left over from another expectation would be misleading.
  .transform((check) => ({ ...check, expected: check.expectation === 'NO_ROWS' || check.expectation === 'HAS_ROWS' ? null : check.expected }));
export type CheckInput = z.output<typeof checkSchema>;

/** Sent fields only; the merged check is validated again with checkSchema. */
export const checkPatchSchema = z.object({
  name: z.string().optional(),
  description: z.string().nullable().optional(),
  query: z.string().optional(),
  expectation: z.string().optional(),
  expected: z.string().nullable().optional(),
});

/** PostgreSQL identifiers are at most 63 bytes. */
const identifier = z.string().min(1, 'Required').max(63);
const columnRef = z.object({ schema: identifier, table: identifier, column: identifier });

export const checkTemplateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ORPHANED_ROWS'), source: columnRef, parent: columnRef }),
  z.object({
    kind: z.literal('DUPLICATES'),
    source: z.object({ schema: identifier, table: identifier, columns: z.array(identifier).min(1, 'Choose at least one column').max(10) }),
  }),
  z.object({ kind: z.literal('MISSING_VALUES'), source: columnRef }),
]);
