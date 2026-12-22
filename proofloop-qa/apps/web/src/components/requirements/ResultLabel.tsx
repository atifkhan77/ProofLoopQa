import type { LatestResult } from '@/lib/api/traceability';

const RESULT_COLOR: Record<LatestResult['status'], string> = {
  PASSED: 'text-green-500',
  FAILED: 'text-red-500',
  BLOCKED: 'text-orange-500',
  SKIPPED: 'text-yellow-500',
  PENDING: 'text-sidebar-foreground',
};

/** Latest recorded result of a test case, or "Not run". */
export function ResultLabel({ result }: { result: LatestResult | null | undefined }) {
  if (!result) return <span className="shrink-0 text-xs italic text-sidebar-foreground">Not run</span>;
  const executedAt = result.executedAt ? `, ${new Date(result.executedAt).toLocaleString()}` : '';
  return (
    <span className={`shrink-0 text-xs font-semibold ${RESULT_COLOR[result.status]}`} title={`${result.cycleId}${executedAt}`}>
      {result.status}
    </span>
  );
}
