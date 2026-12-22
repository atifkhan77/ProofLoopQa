import { percent } from '../../utils/percent';
import { sum } from './numbers';

export interface TestCaseRow {
  moduleId: string | null;
  automationStatus: string;
  count: number;
}

function progressOf(rows: readonly TestCaseRow[]) {
  const of = (status: string) => sum(rows.filter((row) => row.automationStatus === status).map((row) => row.count));
  const total = sum(rows.map((row) => row.count));
  const automated = of('AUTOMATED');
  return { total, automated, inProgress: of('IN_PROGRESS'), manual: of('MANUAL'), rate: percent(automated, total) };
}

/** Modules without test cases are left out: there is no progress to report. */
export function buildAutomation(rows: readonly TestCaseRow[], modules: ReadonlyArray<{ id: string; name: string }>) {
  const perModule = modules.map(({ id, name }) => ({ id, name, ...progressOf(rows.filter((row) => row.moduleId === id)) }));
  const unlinked = { id: 'unassigned', name: 'Without requirement', ...progressOf(rows.filter((row) => row.moduleId === null)) };
  return { ...progressOf(rows), modules: [...perModule, unlinked].filter((module) => module.total > 0) };
}

export type AutomationReport = ReturnType<typeof buildAutomation>;
