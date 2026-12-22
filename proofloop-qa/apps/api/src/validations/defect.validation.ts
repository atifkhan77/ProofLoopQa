import { z } from 'zod';
import { AGE_BUCKET_KEYS } from '../services/defects/ageing';

export const DEFECT_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const DEFECT_STATUSES = ['OPEN', 'IN_PROGRESS', 'IN_REVIEW', 'CLOSED'] as const;

const severity = z.enum(DEFECT_SEVERITIES, { errorMap: () => ({ message: 'Invalid severity' }) });
const status = z.enum(DEFECT_STATUSES, { errorMap: () => ({ message: 'Invalid status' }) });

export const createDefectSchema = z.object({
  // Uppercase so BUG-001 and bug-001 collide on @@unique([projectId, bugId]) (cf. DATA-04).
  // Omitted: the server assigns the next BUG-nnn.
  bugId: z.string().trim().toUpperCase().min(1, 'Bug ID is required').optional(),
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().trim().min(1, 'Description is required'),
  stepsToReproduce: z.string().trim().optional(),
  severity,
  status: status.default('OPEN'),
  testCaseId: z.string().trim().optional(),
  testExecutionId: z.string().trim().optional(),
  jiraTicketId: z.string().trim().optional(),
  assigneeId: z.string().trim().optional(),
});

export const updateDefectSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').optional(),
  description: z.string().trim().min(1, 'Description is required').optional(),
  stepsToReproduce: z.string().trim().optional(), // '' clears it (stored as null)
  severity: severity.optional(),
  status: status.optional(),
  assigneeId: z.string().trim().optional().or(z.literal('')), // '' unassigns
  // Precondition: the updatedAt the client last saw. A newer version answers 409.
  updatedAt: z.string().datetime({ message: 'Invalid updatedAt' }).optional(),
});

/** "OPEN,IN_PROGRESS" as an array; every item must be a known value. */
const listOf = <T extends z.ZodTypeAny>(item: T) =>
  z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(item));

const filterId = z.string().trim().min(1).max(100);

/** 'none' selects defects without an assignee / linked test case. */
const defectFilters = {
  q: z.string().trim().max(100).optional(),
  status: listOf(status).optional(),
  severity: listOf(severity).optional(),
  assigneeId: filterId.optional(),
  reporterId: filterId.optional(),
  testCaseId: filterId.optional(),
  age: z.enum(AGE_BUCKET_KEYS, { errorMap: () => ({ message: 'Invalid age' }) }).optional(),
};

/** GET /projects/:id/defects query (PERF-03). limit omitted = full list. */
export const listDefectsQuerySchema = z.object({
  ...defectFilters,
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  sort: z.enum(['createdAt', 'updatedAt', 'title', 'severity', 'status']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const exportDefectsQuerySchema = z.object(defectFilters);

export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const trendsQuerySchema = z.object({ weeks: z.coerce.number().int().min(1).max(52).default(12) });

export const similarDefectsSchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().trim().optional(),
});

export const commentSchema = z.object({
  body: z.string().trim().min(1, 'Comment is required').max(5000, 'Comment must be at most 5000 characters'),
});

export type CreateDefectInput = z.infer<typeof createDefectSchema>;
export type UpdateDefectInput = z.infer<typeof updateDefectSchema>;
export type DefectFilters = z.infer<typeof exportDefectsQuerySchema>;
export type ListDefectsQuery = z.infer<typeof listDefectsQuerySchema>;
