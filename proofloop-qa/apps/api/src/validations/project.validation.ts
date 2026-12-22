import { z } from 'zod';

// trim() must run before min(1): checks apply in order, so `.min(1).trim()`
// would accept "   " and store an empty string.
const projectName = z
  .string()
  .trim()
  .min(1, 'Project name is required')
  .max(200, 'Project name must be at most 200 characters');
const description = z.string().trim().max(2000, 'Description must be at most 2000 characters');

export const createProjectSchema = z.object({
  name: projectName,
  description: description.optional(),
});

/** Omitted fields stay as they are; an empty or null description clears it. */
export const updateProjectSchema = z.object({
  name: projectName.optional(),
  description: description.nullable().optional(),
});

export const createModuleSchema = z.object({
  name: z.string().trim().min(1, 'Module name is required').max(200, 'Module name must be at most 200 characters'),
  description: description.optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type CreateModuleInput = z.infer<typeof createModuleSchema>;
