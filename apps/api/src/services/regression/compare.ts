export interface CycleResult {
  testCaseId: string;
  tcId: string;
  title: string;
  status: string;
}

export interface ComparedTestCase {
  testCaseId: string;
  tcId: string;
  title: string;
  /** null = not part of that cycle. */
  baseStatus: string | null;
  targetStatus: string | null;
}

export const COMPARISON_GROUPS = ['newlyFailing', 'stillFailing', 'fixed', 'stillPassing', 'notComparable', 'added', 'removed'] as const;
export type ComparisonGroup = (typeof COMPARISON_GROUPS)[number];
export type CycleComparison = Record<ComparisonGroup, ComparedTestCase[]>;

const isConclusive = (status: string) => status === 'PASSED' || status === 'FAILED';

/**
 * Only PASSED and FAILED can be compared. When either side is PENDING, SKIPPED or BLOCKED the test
 * case is `notComparable`: calling it fixed or newly failing would claim a result nobody recorded.
 */
export function classify(base: string | null, target: string | null): ComparisonGroup {
  if (base === null) return 'added';
  if (target === null) return 'removed';
  if (!isConclusive(base) || !isConclusive(target)) return 'notComparable';
  if (target === 'FAILED') return base === 'FAILED' ? 'stillFailing' : 'newlyFailing';
  return base === 'FAILED' ? 'fixed' : 'stillPassing';
}

export function compareCycles(base: readonly CycleResult[], target: readonly CycleResult[]): CycleComparison {
  const result = Object.fromEntries(COMPARISON_GROUPS.map((group) => [group, []])) as unknown as CycleComparison;
  const baseById = new Map(base.map((row) => [row.testCaseId, row]));
  const targetById = new Map(target.map((row) => [row.testCaseId, row]));
  const all = new Map([...baseById, ...targetById]);
  for (const { testCaseId, tcId, title } of all.values()) {
    const baseStatus = baseById.get(testCaseId)?.status ?? null;
    const targetStatus = targetById.get(testCaseId)?.status ?? null;
    result[classify(baseStatus, targetStatus)].push({ testCaseId, tcId, title, baseStatus, targetStatus });
  }
  for (const group of COMPARISON_GROUPS) result[group].sort((a, b) => a.tcId.localeCompare(b.tcId, 'en', { numeric: true }));
  return result;
}
