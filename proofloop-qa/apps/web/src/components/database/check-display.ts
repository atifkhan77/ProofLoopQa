import type { CheckInput, CheckStatus, Expectation } from '@/lib/api/database-sentinel';

export const inputClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50';
export const labelClass = 'block text-sm font-medium text-foreground';
export const panelClass = 'rounded-xl border border-border bg-sidebar p-5 shadow-sm';

export const EXPECTATION_LABEL: Record<Expectation, string> = {
  NO_ROWS: 'Returns no rows',
  HAS_ROWS: 'Returns at least one row',
  ROW_COUNT_EQUALS: 'Number of rows equals',
  SCALAR_EQUALS: 'Single value equals',
};

export const needsExpectedValue = (expectation: Expectation) => expectation === 'ROW_COUNT_EQUALS' || expectation === 'SCALAR_EQUALS';

export const describeExpectation = ({ expectation, expected }: Pick<CheckInput, 'expectation' | 'expected'>) =>
  needsExpectedValue(expectation) ? `${EXPECTATION_LABEL[expectation]} ${expectation === 'SCALAR_EQUALS' ? `"${expected}"` : expected}` : EXPECTATION_LABEL[expectation];

export const STATUS_LABEL: Record<CheckStatus, string> = { PASSED: 'Passed', FAILED: 'Failed', ERROR: 'Error' };

export const STATUS_CLASS: Record<CheckStatus, string> = {
  PASSED: 'border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  FAILED: 'border-red-600/40 bg-red-500/10 text-red-700 dark:text-red-400',
  ERROR: 'border-amber-600/40 bg-amber-500/10 text-amber-700 dark:text-amber-400',
};

const quoteIdentifier = (name: string) => `"${name.replace(/"/g, '""')}"`;
export const selectAllFrom = ({ schema, table }: { schema: string; table: string }) =>
  `SELECT *\nFROM ${quoteIdentifier(schema)}.${quoteIdentifier(table)}\nLIMIT 100`;

/** Cell text; `null` stays distinguishable from the text "NULL" through the cell's style. */
export const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return 'NULL';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};
