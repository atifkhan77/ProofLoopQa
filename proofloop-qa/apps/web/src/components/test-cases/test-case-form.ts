import { z } from 'zod';
import type { CreateTestCaseData, TestCase, UpdateTestCaseData } from '@/lib/api/test-cases';

/**
 * Mirrors apps/api/src/validations/test-case.validation.ts. Enums are plain strings here: a stored
 * value outside the enum must not block an edit of another field, and the API checks changed values.
 */
export const testCaseFormSchema = z.object({
  tcId: z.string().trim().toUpperCase().min(1, 'Test Case ID is required').max(50, 'Test Case ID is limited to 50 characters'),
  title: z.string().trim().min(1, 'Title is required').max(300, 'Title is limited to 300 characters'),
  description: z.string().trim(),
  preconditions: z.string().trim(),
  testData: z.string().trim(),
  priority: z.string(),
  testType: z.string(),
  automationStatus: z.string(),
  requirementId: z.string(),
  tags: z.string(),
  steps: z.array(
    z.object({
      action: z.string().trim().min(1, 'Action is required'),
      expectedResult: z.string().trim().min(1, 'Expected result is required'),
    }),
  ),
});

export type TestCaseForm = z.infer<typeof testCaseFormSchema>;

const EMPTY: TestCaseForm = {
  tcId: '',
  title: '',
  description: '',
  preconditions: '',
  testData: '',
  priority: 'MEDIUM',
  testType: 'FUNCTIONAL',
  automationStatus: 'MANUAL',
  requirementId: '',
  tags: '',
  steps: [{ action: '', expectedResult: '' }],
};

/** "Smoke, login; smoke" gives ["smoke", "login"]. */
export const parseTags = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,;]/)
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean),
  ),
];

export function toForm(testCase?: TestCase): TestCaseForm {
  if (!testCase) return EMPTY;
  return {
    tcId: testCase.tcId,
    title: testCase.title,
    description: testCase.description ?? '',
    preconditions: testCase.preconditions ?? '',
    testData: testCase.testData ?? '',
    priority: testCase.priority,
    testType: testCase.testType,
    automationStatus: testCase.automationStatus,
    requirementId: testCase.requirementId ?? '',
    tags: testCase.tags.join(', '),
    steps: (testCase.steps ?? []).map(({ action, expectedResult }) => ({ action, expectedResult })),
  };
}

/** POST body: empty optional fields are left out. */
export const toCreateData = (form: TestCaseForm): CreateTestCaseData => ({
  ...form,
  // The selects offer only allowed values when creating.
  priority: form.priority as CreateTestCaseData['priority'],
  testType: form.testType as CreateTestCaseData['testType'],
  automationStatus: form.automationStatus as CreateTestCaseData['automationStatus'],
  description: form.description || undefined,
  preconditions: form.preconditions || undefined,
  testData: form.testData || undefined,
  requirementId: form.requirementId || undefined,
  tags: parseTags(form.tags),
});

/** PATCH body with the changed fields only, or null when nothing changed. */
export function toUpdateData(testCase: TestCase, form: TestCaseForm): UpdateTestCaseData | null {
  const before: Record<string, unknown> = { ...toForm(testCase), tags: testCase.tags };
  const after = { ...form, tags: parseTags(form.tags) };
  const changed = Object.entries(after).filter(([key, value]) => key !== 'tcId' && JSON.stringify(value) !== JSON.stringify(before[key]));
  return changed.length ? { ...Object.fromEntries(changed), updatedAt: testCase.updatedAt } : null;
}
