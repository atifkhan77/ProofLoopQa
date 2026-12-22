import { z } from 'zod';
import {
  createDefect,
  updateDefect,
  DEFECT_SEVERITIES,
  DEFECT_STATUSES,
  type Defect,
} from '@/lib/api/defects';

// Mirrors apps/api/src/validations/defect.validation.ts.
export const defectSchema = z.object({
  bugId: z.string().trim().toUpperCase(), // empty: assigned by the server
  title: z.string().trim().min(1, 'Title is required'),
  description: z.string().trim().min(1, 'Description is required'),
  stepsToReproduce: z.string().trim(),
  severity: z.enum(DEFECT_SEVERITIES),
  status: z.enum(DEFECT_STATUSES),
  // Optional: no test case is a valid choice (the select is disabled in edit mode).
  testCaseId: z.string().trim().optional(),
  assigneeId: z.string().trim(),
});

export type DefectFormValues = z.infer<typeof defectSchema>;
export type DefectInitialValues = Partial<DefectFormValues> & { testExecutionId?: string };

const EMPTY: DefectFormValues = {
  bugId: '',
  title: '',
  description: '',
  stepsToReproduce: '',
  severity: 'MEDIUM',
  status: 'OPEN',
  testCaseId: '',
  assigneeId: '',
};

export const newDefectValues = (initial?: DefectInitialValues): DefectFormValues => ({ ...EMPTY, ...initial });

export const valuesOf = (defect: Defect): DefectFormValues => ({
  bugId: defect.bugId,
  title: defect.title,
  description: defect.description,
  stepsToReproduce: defect.stepsToReproduce ?? '',
  severity: defect.severity,
  status: defect.status,
  testCaseId: defect.testCaseId ?? '',
  assigneeId: defect.assigneeId ?? '',
});

/**
 * '' is sent as-is so the API clears steps / unassigns ('' -> null). Bug ID and linked test case
 * are fixed after creation. `updatedAt` makes the API reject the edit if `base` is outdated.
 */
export const saveEdit = (base: Defect, data: DefectFormValues) =>
  updateDefect(base.id, {
    title: data.title,
    description: data.description,
    stepsToReproduce: data.stepsToReproduce,
    severity: data.severity,
    status: data.status,
    assigneeId: data.assigneeId,
    updatedAt: base.updatedAt,
  });

export const saveNew = (projectId: string, data: DefectFormValues, testExecutionId?: string) =>
  createDefect(projectId, {
    bugId: data.bugId || undefined,
    title: data.title,
    description: data.description,
    severity: data.severity,
    status: data.status,
    stepsToReproduce: data.stepsToReproduce || undefined,
    testCaseId: data.testCaseId || undefined,
    testExecutionId,
    assigneeId: data.assigneeId || undefined,
  });
