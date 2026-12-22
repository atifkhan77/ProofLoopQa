import { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { formatDateTime } from '@/components/defects/defect-format';
import { useLoad } from '@/components/risks/use-load';
import { getApiErrorMessage } from '@/lib/api-error';
import { getRunComparison, type RunComparison } from '@/lib/api/root-cause';
import ErrorNotice from './ErrorNotice';
import { count, formatDuration } from './labels';

function durationText({ currentMs, baselineMs, changePercent }: RunComparison['duration']): string {
  const change = changePercent === null ? '' : ` (${changePercent > 0 ? '+' : ''}${changePercent}%)`;
  return `${formatDuration(baselineMs)} → ${formatDuration(currentMs)}${change}`;
}

function environmentText({ changed, current, baseline }: RunComparison['environment']): string {
  return changed ? `Changed: ${baseline ?? 'none'} → ${current ?? 'none'}` : `Same (${current ?? 'none'})`;
}

function Differences({ comparison }: { comparison: RunComparison }) {
  const { baseline, newFailures, newFailureCount, notRunCount } = comparison;
  if (!baseline) return <p className="text-sm text-sidebar-foreground">There is no earlier passing run of this automation project to compare with.</p>;
  return (
    <div className="space-y-3 text-sm text-foreground">
      <p>Compared with {baseline.runId} of {formatDateTime(baseline.createdAt)}.</p>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
        <dt className="text-sidebar-foreground">Duration</dt>
        <dd>{durationText(comparison.duration)}</dd>
        <dt className="text-sidebar-foreground">Environment</dt>
        <dd>{environmentText(comparison.environment)}</dd>
        {notRunCount !== null && notRunCount > 0 && (
          <>
            <dt className="text-sidebar-foreground">No longer run</dt>
            <dd>{count(notRunCount, 'test')}</dd>
          </>
        )}
      </dl>
      {newFailureCount === 0 ? (
        <p className="text-sidebar-foreground">No failed test was recorded; the run failed as a whole.</p>
      ) : (
        <>
          <h4 className="font-medium">{count(newFailureCount, 'new failure')}</h4>
          <ul className="max-h-60 list-disc space-y-1 overflow-y-auto pl-5">
            {newFailures.map((test) => (
              <li key={`${test.project}|${test.file}|${test.title}`} className="break-words">
                {test.title} <span className="text-sidebar-foreground">({test.previousStatus === null ? 'not in that run' : `was ${test.previousStatus}`})</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default function ComparisonPanel({ executionId }: { executionId: string }) {
  const { data, error, isLoading } = useLoad(useCallback(() => getRunComparison(executionId), [executionId]));
  return (
    <section aria-labelledby="comparison-title" className="space-y-3 rounded-lg border border-border bg-background p-4">
      <h3 id="comparison-title" className="text-sm font-semibold text-foreground">Since the last passing run</h3>
      {isLoading ? (
        <Loader2 role="status" aria-label="Comparing" className="h-5 w-5 animate-spin text-primary" />
      ) : error || !data ? (
        <ErrorNotice message={getApiErrorMessage(error, 'Failed to compare the run')} />
      ) : (
        <Differences comparison={data} />
      )}
    </section>
  );
}
