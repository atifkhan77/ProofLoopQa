import { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { RESULT_DISPLAY } from '@/components/test-cycles/cycle-display';
import { getApiErrorMessage } from '@/lib/api-error';
import { compareCycles, type ComparedTestCase, type ComparisonGroup } from '@/lib/api/regression';
import { getProjectTestCycles, type ExecutionStatus, type TestCycle } from '@/lib/api/test-cycles';
import { GROUP_LABELS } from './regression-display';

const GROUPS = Object.keys(GROUP_LABELS) as ComparisonGroup[];
const resultLabel = (status: ExecutionStatus | null) => (status ? RESULT_DISPLAY[status].label : 'Not in cycle');

function Group({ group, rows }: { group: ComparisonGroup; rows: ComparedTestCase[] }) {
  const { title, description } = GROUP_LABELS[group];
  return (
    <details open={rows.length > 0 && group !== 'stillPassing'} className="rounded-xl border border-border bg-sidebar p-4">
      <summary className="cursor-pointer text-sm font-semibold text-foreground">
        {title}: {rows.length} <span className="font-normal text-sidebar-foreground">{description}</span>
      </summary>
      {rows.length > 0 && (
        <ul aria-label={title} className="mt-3 divide-y divide-border text-sm text-foreground">
          {rows.map((row) => (
            <li key={row.testCaseId} className="flex flex-wrap justify-between gap-2 py-2">
              <span className="min-w-0 break-words">
                <span className="font-mono text-xs font-semibold">{row.tcId}</span> {row.title}
              </span>
              <span className="text-xs text-sidebar-foreground">
                {resultLabel(row.baseStatus)} → {resultLabel(row.targetStatus)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

function Comparison({ projectId, base, target }: { projectId: string; base: string; target: string }) {
  const load = useCallback(() => compareCycles(projectId, base, target), [projectId, base, target]);
  const { data, error, isLoading } = useLoad(load);
  if (isLoading) return <Loader2 className="mx-auto my-8 h-8 w-8 animate-spin text-primary" aria-label="Comparing cycles" />;
  if (error || !data) return <ErrorAlert message={getApiErrorMessage(error, 'Failed to compare the cycles')} />;
  return (
    <div className="space-y-3">
      {[data.base, data.target].some(({ status }) => status === 'PLANNED' || status === 'IN_PROGRESS') && (
        <p className="text-sm text-foreground">At least one of these cycles is still open, so the comparison can change.</p>
      )}
      {GROUPS.map((group) => (
        <Group key={`${base}-${target}-${group}`} group={group} rows={data.groups[group]} />
      ))}
    </div>
  );
}

interface CompareViewProps {
  projectId: string;
  /** Cycle IDs from the URL. */
  base: string | null;
  target: string | null;
  onChange: (pair: { base?: string; target?: string }) => void;
}

export default function CompareView({ projectId, base, target, onChange }: CompareViewProps) {
  const load = useCallback(() => getProjectTestCycles(projectId), [projectId]);
  const { data: cycles, error } = useLoad(load);
  if (error) return <ErrorAlert message={getApiErrorMessage(error, 'Failed to load test cycles')} />;
  if (!cycles) return <Loader2 className="mx-auto my-16 h-8 w-8 animate-spin text-primary" aria-label="Loading test cycles" />;
  if (cycles.length < 2) {
    return <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-sidebar-foreground">A comparison needs at least two test cycles.</p>;
  }

  // Newest first: by default the newest cycle is compared with the one created before it.
  const targetId = target ?? cycles.find(({ id }) => id !== base)!.id;
  const position = cycles.findIndex(({ id }) => id === targetId);
  const baseId = base ?? (cycles[position + 1] ?? cycles.find(({ id }) => id !== targetId)!).id;
  const select = (id: string, label: string, value: string, exclude: string, change: (next: string) => void) => (
    <div className="min-w-0 flex-1 basis-60">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => change(event.target.value)}
        className="w-full rounded-md border border-border bg-sidebar px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
      >
        {cycles
          .filter((cycle: TestCycle) => cycle.id !== exclude)
          .map((cycle) => (
            <option key={cycle.id} value={cycle.id}>
              {cycle.cycleId}: {cycle.name}
            </option>
          ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4">
        {select('compare-base', 'Baseline', baseId, targetId, (next) => onChange({ base: next, target: targetId }))}
        {select('compare-target', 'Compared cycle', targetId, baseId, (next) => onChange({ base: baseId, target: next }))}
      </div>
      <Comparison projectId={projectId} base={baseId} target={targetId} />
    </div>
  );
}
