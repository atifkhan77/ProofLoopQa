import { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { formatDateTime, SEVERITY_LABELS } from '@/components/defects/defect-format';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProjectDefectsPage, type Defect } from '@/lib/api/defects';
import { getFailedRuns, type FailedRun, type TargetKind } from '@/lib/api/root-cause';
import ErrorNotice from './ErrorNotice';
import { count } from './labels';
import type { Target } from './TargetReport';

const PAGE_SIZE = 20;

interface Item extends Target {
  title: string;
  detail: string;
}

const defectItem = (defect: Defect & { rootCauseHypothesis?: string | null }): Item => ({
  kind: 'defect',
  id: defect.id,
  name: `${defect.bugId}: ${defect.title}`,
  hasAnalysis: !!defect.rootCauseHypothesis,
  title: `${defect.bugId} ${defect.title}`,
  detail: SEVERITY_LABELS[defect.severity],
});

const runItem = (run: FailedRun): Item => ({
  kind: 'run',
  id: run.id,
  name: `${run.runId} of ${run.automationProject.name}`,
  hasAnalysis: !!run.rootCauseHypothesis,
  title: `${run.runId} ${run.automationProject.name}`,
  detail: [count(run.failedCount, 'failed test'), run.projectEnvironment?.name, formatDateTime(run.createdAt)].filter(Boolean).join(' · '),
});

async function loadPage(kind: TargetKind, projectId: string, offset: number): Promise<{ items: Item[]; total: number }> {
  if (kind === 'defect') {
    const { items, total } = await getProjectDefectsPage(projectId, { limit: PAGE_SIZE, offset });
    return { items: items.map(defectItem), total };
  }
  const { items, total } = await getFailedRuns(projectId, PAGE_SIZE, offset);
  return { items: items.map(runItem), total };
}

interface TargetListProps {
  kind: TargetKind;
  projectId: string;
  selectedId: string | null;
  /** Changes after an analysis was stored. */
  version: number;
  onSelect: (target: Target) => void;
}

export default function TargetList({ kind, projectId, selectedId, version, onSelect }: TargetListProps) {
  const [page, setPage] = useState(0);
  const { data, error, isLoading } = useLoad(useCallback(() => loadPage(kind, projectId, page * PAGE_SIZE), [kind, projectId, page]), version);

  if (error) return <ErrorNotice message={getApiErrorMessage(error, 'Failed to load the list')} />;
  if (!data) return <Loader2 role="status" aria-label="Loading list" className="mx-auto my-10 h-6 w-6 animate-spin text-primary" />;
  if (data.total === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-sidebar-foreground">
        {kind === 'defect' ? 'No defects recorded in this project.' : 'No failed automation runs in this project.'}
      </p>
    );
  }

  const pages = Math.ceil(data.total / PAGE_SIZE);
  return (
    <div className="space-y-3" aria-busy={isLoading}>
      <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-sidebar lg:max-h-[36rem]">
        {data.items.map(({ title, detail, ...target }) => (
          <li key={target.id}>
            <button
              type="button"
              aria-current={selectedId === target.id}
              onClick={() => onSelect(target)}
              className={`w-full border-l-4 p-3 text-left hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${
                selectedId === target.id ? 'border-primary bg-sidebar-accent' : 'border-transparent'
              }`}
            >
              <span className="block truncate text-sm font-medium text-foreground">{title}</span>
              <span className="mt-0.5 block text-xs text-sidebar-foreground">
                {detail}
                {target.hasAnalysis && ' · Analysed'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav aria-label="List pages" className="flex items-center justify-between text-sm text-sidebar-foreground">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} of {pages}</span>
          <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
    </div>
  );
}
