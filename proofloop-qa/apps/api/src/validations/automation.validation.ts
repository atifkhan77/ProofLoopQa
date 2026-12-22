import { z } from 'zod';
import { safeUrlSchema } from './common.validation';

/** Stored and shown in plain text, so a token in the URL (https://user:token@host) is refused. */
const hasCredentials = (value: string) => {
  if (!URL.canParse(value)) return false;
  const { username, password } = new URL(value);
  return username !== '' || password !== '';
};

const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]*$/;

const automationProjectFields = z.object({
  name: z.string().trim().min(1, 'Automation project name is required').max(200),
  description: z.string().trim().max(2000).optional(),
  // '' means "no repository".
  repository: safeUrlSchema.refine((value) => !hasCredentials(value), 'Remove the user name or token from the URL').optional(),
  branch: z.string().trim().max(200).regex(BRANCH, 'Not a valid branch name').optional(),
});

export const createAutomationProjectSchema = automationProjectFields;

export const updateAutomationProjectSchema = automationProjectFields
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), { message: 'Nothing to update' });

const triggerSchema = z.enum(['MANUAL', 'SCHEDULED', 'CI_CD']);

export const triggerExecutionSchema = z.object({
  environmentId: z.string().trim().optional(),
  trigger: triggerSchema.default('MANUAL'),
});

const runStatusSchema = z.enum(['PENDING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED']);

/** ?status=PASSED,FAILED&trigger=MANUAL&environmentId=<id>|none&limit&offset. Default: the 50 newest runs. */
export const listRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(runStatusSchema))
    .optional(),
  trigger: triggerSchema.optional(),
  environmentId: z.string().trim().min(1).optional(),
});

/** Plain file name only: written into the sandbox workspace, so no path separators or "..". */
export const SCRIPT_FILE_NAME = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\.spec\.ts$/;

export const generateScriptSchema = z.object({
  testCaseId: z.string().trim().min(1, 'testCaseId is required'),
});

export const updateScriptSchema = z
  .object({
    code: z.string().min(1, 'Script code is required').max(100_000, 'Script is too large (max 100,000 characters)').optional(),
    fileName: z
      .string()
      .trim()
      .max(120)
      .regex(SCRIPT_FILE_NAME, 'Use lowercase letters, digits, "-" or "_", ending in .spec.ts')
      .optional(),
    status: z.enum(['DRAFT', 'APPROVED']).optional(),
    /** Version the caller reviewed; a newer one on the server answers 409. */
    updatedAt: z.coerce.date().optional(),
  })
  .refine((d) => d.code !== undefined || d.fileName !== undefined || d.status !== undefined, {
    message: 'Nothing to update',
  });
