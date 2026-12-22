import { percent } from '../../utils/percent';

export type StatusCounts = Readonly<Record<string, number>>;

/**
 * passRate = passed / all test cases of the cycle, so it only reaches 100 when everything ran.
 * executedPassRate = passed / (passed + failed), or null while nothing conclusive was recorded.
 */
export function cycleStats(counts: StatusCounts) {
  const of = (status: string) => counts[status] ?? 0;
  const totalCount = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const passedCount = of('PASSED');
  const failedCount = of('FAILED');
  const executedCount = totalCount - of('PENDING');
  const conclusive = passedCount + failedCount;
  return {
    totalCount,
    passedCount,
    failedCount,
    skippedCount: of('SKIPPED'),
    pendingCount: of('PENDING'),
    blockedCount: of('BLOCKED'),
    executedCount,
    passRate: percent(passedCount, totalCount) ?? 0,
    progress: percent(executedCount, totalCount) ?? 0,
    executedPassRate: percent(passedCount, conclusive),
  };
}

export function countStatuses(rows: ReadonlyArray<{ status: string }>): StatusCounts {
  const counts: Record<string, number> = {};
  for (const { status } of rows) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}
