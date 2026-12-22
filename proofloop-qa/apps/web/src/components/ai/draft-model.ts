import type { DraftContent, GeneratedTestCaseDraft } from '@/lib/api/ai';

export interface EditableStep {
  /** Stable React key: steps can be removed from the middle. */
  key: string;
  action: string;
  expectedResult: string;
}

export interface EditableDraft extends Omit<DraftContent, 'steps'> {
  key: string;
  isSelected: boolean;
  steps: EditableStep[];
  possibleDuplicate: GeneratedTestCaseDraft['possibleDuplicate'];
}

export const newStep = (action = '', expectedResult = ''): EditableStep => ({ key: crypto.randomUUID(), action, expectedResult });

/** Likely duplicates start unselected, so saving them is a deliberate choice. */
export const toEditable = (draft: GeneratedTestCaseDraft): EditableDraft => ({
  ...draft,
  key: crypto.randomUUID(),
  isSelected: draft.possibleDuplicate === null,
  steps: draft.steps.map((step) => newStep(step.action, step.expectedResult)),
});

export const toContent = (draft: EditableDraft): DraftContent => ({
  title: draft.title,
  description: draft.description,
  preconditions: draft.preconditions,
  technique: draft.technique,
  priority: draft.priority,
  testType: draft.testType,
  steps: draft.steps.map(({ action, expectedResult }) => ({ action, expectedResult })),
});

/** What the API would reject, as a message for the user; null when the draft can be saved. */
export function draftProblem(draft: EditableDraft): string | null {
  if (!draft.title.trim()) return 'Enter a title.';
  if (draft.steps.length === 0) return 'Add at least one step.';
  const incomplete = draft.steps.findIndex((step) => !step.action.trim() || !step.expectedResult.trim());
  return incomplete === -1 ? null : `Complete the action and expected result of step ${incomplete + 1}.`;
}
