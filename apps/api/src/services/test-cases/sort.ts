export type SortKey = 'tcId' | 'priority';

const PRIORITY_RANK: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3 };
const natural = new Intl.Collator('en', { numeric: true });

/** Sorted copy. Equal priorities are ordered by ID, ascending; unknown priorities rank lowest. */
export function sortKeys<T extends { tcId: string; priority: string }>(rows: readonly T[], key: SortKey, order: 'asc' | 'desc'): T[] {
  const direction = order === 'asc' ? 1 : -1;
  const byId = (a: T, b: T) => natural.compare(a.tcId, b.tcId);
  const rank = (row: T) => PRIORITY_RANK[row.priority] ?? 0;
  return [...rows].sort((a, b) => (key === 'tcId' ? direction * byId(a, b) : direction * (rank(a) - rank(b)) || byId(a, b)));
}
