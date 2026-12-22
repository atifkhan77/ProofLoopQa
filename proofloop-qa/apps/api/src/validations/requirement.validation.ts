import { z } from 'zod';
import { MAX_CRITERIA } from '../services/requirements/criteria-sync';
import { REQUIREMENT_STATUSES } from '../services/requirements/status-workflow';

const title = z.string().trim().min(1, 'Title is required').max(300, 'Title must be at most 300 characters');
const description = z.string().trim().min(1, 'Description is required').max(10_000, 'Description must be at most 10000 characters');
const priority = z.enum(['HIGH', 'MEDIUM', 'LOW'], { errorMap: () => ({ message: 'Invalid priority' }) });
const businessCriticality = z.enum(['CRITICAL', 'HIGH', 'MODERATE', 'LOW'], {
  errorMap: () => ({ message: 'Invalid criticality' }),
});
const status = z.enum(REQUIREMENT_STATUSES, { errorMap: () => ({ message: 'Invalid status' }) });

const criterionText = z
  .string({ required_error: 'Acceptance criterion is required' })
  .trim()
  .min(1, 'Acceptance criterion is required')
  .max(1000, 'Acceptance criterion must be at most 1000 characters');

export const acceptanceCriterionSchema = z.object({ description: criterionText });

const criteriaList = <T extends z.ZodTypeAny>(item: T) =>
  z.array(item).max(MAX_CRITERIA, `At most ${MAX_CRITERIA} acceptance criteria are allowed`);

export const requirementSchema = z.object({
  // Uppercased so 'req-001' and 'REQ-001' collide on @@unique([projectId, reqId]).
  reqId: z.string().trim().toUpperCase().min(1, 'Requirement ID is required').max(50, 'Requirement ID must be at most 50 characters'), // e.g., REQ-001
  title,
  description,
  priority,
  businessCriticality,
  acceptanceCriteria: criteriaList(acceptanceCriterionSchema).default([]),
});

/** reqId is fixed after creation; status changes only through PATCH /requirements/:id/status. */
export const updateRequirementSchema = z.object({
  title: title.optional(),
  description: description.optional(),
  priority: priority.optional(),
  businessCriticality: businessCriticality.optional(),
  // The complete new list: entries with a known id are kept or edited, entries without one are added, the rest is removed.
  acceptanceCriteria: criteriaList(acceptanceCriterionSchema.extend({ id: z.string().optional() })).optional(),
});

export const requirementStatusSchema = z.object({ status });

const listFilters = {
  // limit omitted = full list, as in defect.validation.ts (PERF-03).
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().max(100).optional(),
  status: status.optional(),
  priority: priority.optional(),
};

export const listModuleRequirementsQuerySchema = z.object(listFilters);
export const listProjectRequirementsQuerySchema = z.object({ ...listFilters, moduleId: z.string().optional() });

export const updateModuleSchema = z.object({
  name: z.string().trim().min(1, 'Module name is required').max(200, 'Module name must be at most 200 characters').optional(),
  description: z.string().trim().max(2000, 'Description must be at most 2000 characters').nullable().optional(), // '' or null clears it
});

export const deleteModuleQuerySchema = z.object({
  force: z.enum(['true', 'false'], { errorMap: () => ({ message: 'force must be true or false' }) }).default('false'),
});

export type RequirementInput = z.infer<typeof requirementSchema>;
export type RequirementUpdate = z.infer<typeof updateRequirementSchema>;
export type RequirementListQuery = z.infer<typeof listProjectRequirementsQuerySchema>;
