import type { TestCase } from '@/lib/api/test-cases';
import type { CheckListItem } from './CheckList';

export const toCheckListItems = (testCases: TestCase[]): CheckListItem[] =>
  testCases.map(({ id, tcId, title, testType, priority }) => ({ id, code: tcId, label: title, hint: `${testType} · ${priority}` }));
