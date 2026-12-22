import type { TestCycleStats } from '@/lib/api/test-cycles';
import { countOf, describeProgress, RESULT_DISPLAY, RESULT_ORDER } from './cycle-display';

/** Share of each result in the cycle. The counts below it carry the same values as text. */
export default function CycleProgress({ stats }: { stats: TestCycleStats }) {
  const recorded = RESULT_ORDER.filter((status) => status !== 'PENDING' && countOf(stats, status) > 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2 text-xs">
        <span className="text-sidebar-foreground">
          {stats.executedCount} of {stats.totalCount} executed ({stats.progress}%)
        </span>
        <span className="font-semibold text-foreground">
          {stats.executedCount === 0 ? 'No results yet' : `${stats.passRate}% Pass Rate (${stats.passedCount} of ${stats.totalCount})`}
        </span>
      </div>
      <div role="img" aria-label={`Results: ${describeProgress(stats)}`} className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-sidebar-accent">
        {recorded.map((status) => (
          <div
            key={status}
            title={`${RESULT_DISPLAY[status].label}: ${countOf(stats, status)}`}
            className={`h-full ${RESULT_DISPLAY[status].fill}`}
            style={{ width: `${(countOf(stats, status) / stats.totalCount) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground">
        {RESULT_ORDER.map((status) => {
          const { Icon, icon, label } = RESULT_DISPLAY[status];
          return (
            <li key={status} className="inline-flex items-center gap-1">
              <Icon className={`h-3.5 w-3.5 ${icon}`} aria-hidden="true" />
              {countOf(stats, status)} {label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
