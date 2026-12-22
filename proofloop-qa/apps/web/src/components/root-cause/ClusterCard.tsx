import { Bug } from 'lucide-react';
import { formatDateTime } from '@/components/defects/defect-format';
import { Button } from '@/components/ui/button';
import type { FailureCluster } from '@/lib/api/root-cause';
import { BEHAVIOUR_LABELS, CATEGORY_LABELS, count, NEUTRAL, PILL } from './labels';
import type { Target } from './TargetReport';

interface ClusterCardProps {
  cluster: FailureCluster;
  onOpenRun: (target: Target) => void;
  /** Absent for roles that cannot create defects. */
  onReport?: () => void;
}

export default function ClusterCard({ cluster, onOpenRun, onReport }: ClusterCardProps) {
  const { tests, testCount, runs, runCount, behaviour, passedSince } = cluster;
  return (
    <li data-testid="failure-cluster" className="space-y-3 rounded-xl border border-border bg-sidebar p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">{CATEGORY_LABELS[cluster.category]}</h3>
          <span className={`${PILL} ${behaviour === 'FLAKY' ? 'border-yellow-500/40 bg-yellow-500/10 text-foreground' : NEUTRAL}`}>
            {behaviour ? BEHAVIOUR_LABELS[behaviour] : 'Seen once'}
          </span>
        </div>
        {onReport && (
          <Button size="sm" variant="outline" onClick={onReport}>
            <Bug aria-hidden="true" /> Report defect
          </Button>
        )}
      </div>
      <p className="text-sm text-sidebar-foreground">
        {count(cluster.occurrences, 'failure')} in {count(runCount, 'run')}. First seen {formatDateTime(cluster.firstSeen)}, last seen {formatDateTime(cluster.lastSeen)}.
        {passedSince > 0 && ` Affected tests passed in ${count(passedSince, 'later run')}.`}
      </p>
      <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-sidebar-accent p-2 font-mono text-xs text-foreground">
        {cluster.excerpt ?? 'No error message was recorded.'}
      </pre>
      {tests.length > 0 && (
        <details className="text-sm text-foreground">
          <summary className="cursor-pointer">{count(testCount, 'affected test')}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {tests.map(({ title, file }) => (
              <li key={`${file}|${title}`} className="break-words">
                {title} {file && <span className="break-all font-mono text-xs text-sidebar-foreground">{file}</span>}
              </li>
            ))}
            {testCount > tests.length && <li>and {testCount - tests.length} more</li>}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-sidebar-foreground">
        <span>{runCount > runs.length ? `Newest ${runs.length} runs:` : 'Runs:'}</span>
        {runs.map((run) => (
          <Button
            key={run.executionId}
            size="xs"
            variant="outline"
            aria-label={`Open ${run.runId} of ${run.automationProjectName}`}
            title={run.automationProjectName}
            onClick={() => onOpenRun({ kind: 'run', id: run.executionId, name: `${run.runId} of ${run.automationProjectName}`, hasAnalysis: run.hasAnalysis })}
          >
            {run.runId}
          </Button>
        ))}
      </div>
    </li>
  );
}
