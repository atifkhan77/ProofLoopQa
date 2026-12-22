import type { TestCaseUsage } from '@/lib/api/test-cases';

export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const TEST_TYPES = ['FUNCTIONAL', 'UI', 'API', 'DATABASE', 'REGRESSION', 'SECURITY'] as const;
export const AUTOMATION_STATUSES = ['MANUAL', 'IN_PROGRESS', 'AUTOMATED'] as const;

const ACRONYMS = new Set(['UI', 'API']);
const NEUTRAL = 'bg-sidebar-accent text-sidebar-foreground';

const AUTOMATION_CLASS = new Map([
  ['AUTOMATED', 'bg-green-500/10 text-green-700 dark:text-green-400'],
  ['IN_PROGRESS', 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400'],
]);
const RESULT_CLASS = new Map([
  ['PASSED', 'bg-green-500/10 text-green-700 dark:text-green-400'],
  ['FAILED', 'bg-red-500/10 text-red-700 dark:text-red-400'],
  ['BLOCKED', 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400'],
]);

// Stored values can be outside today's enums (older imports, generated rows): never look up blindly.
export const automationClass = (status: string) => AUTOMATION_CLASS.get(status) ?? NEUTRAL;
export const resultClass = (status: string) => RESULT_CLASS.get(status) ?? NEUTRAL;

/** IN_PROGRESS as "IN PROGRESS"; missing values as a dash. */
export const upperLabel = (value: string | null | undefined) => (value ? value.replace(/_/g, ' ') : '–');

/** IN_PROGRESS as "In Progress", API stays "API". */
export const optionLabel = (value: string) =>
  value
    .split('_')
    .map((word) => (ACRONYMS.has(word) ? word : word.charAt(0) + word.slice(1).toLowerCase()))
    .join(' ');

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const sumUsage = (usages: readonly (TestCaseUsage | undefined)[]): TestCaseUsage =>
  usages.reduce<TestCaseUsage>(
    (sum, usage) => ({
      executions: sum.executions + (usage?.executions ?? 0),
      scripts: sum.scripts + (usage?.scripts ?? 0),
      defects: sum.defects + (usage?.defects ?? 0),
    }),
    { executions: 0, scripts: 0, defects: 0 },
  );

/** What the user loses, for the delete dialog. */
export function describeDelete({ executions, scripts, defects }: TestCaseUsage): string {
  const lost = [executions && plural(executions, 'execution result'), scripts && plural(scripts, 'generated script')].filter(Boolean);
  const parts = ['The steps are deleted too.'];
  if (lost.length) parts.push(`This also deletes ${lost.join(' and ')}.`);
  if (defects) parts.push(`${plural(defects, 'linked defect')} will be kept but unlinked.`);
  return [...parts, 'This cannot be undone.'].join(' ');
}
