export type StatusCounts = Readonly<Record<string, number>>;

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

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
    passRate: percent(passedCount, totalCount),
    progress: percent(executedCount, totalCount),
    executedPassRate: conclusive > 0 ? percent(passedCount, conclusive) : null,
  };
}

export function countStatuses(rows: ReadonlyArray<{ status: string }>): StatusCounts {
  const counts: Record<string, number> = {};
  for (const { status } of rows) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}
