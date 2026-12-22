import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { getDatabaseCheckRuns } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { Loading, Notice } from './Notice';
import StatusBadge from './StatusBadge';
import { useLoad } from './use-load';

const PAGE_SIZE = 10;

/** `version` changes when the check ran again. */
export default function CheckHistory({ checkId, version }: { checkId: string; version: number }) {
  const [page, setPage] = useState(0);
  const load = useCallback(() => getDatabaseCheckRuns(checkId, { limit: PAGE_SIZE, offset: page * PAGE_SIZE }), [checkId, page]);
  const { data, error } = useLoad(load, version);

  if (error !== null) return <Notice tone="error">{getApiErrorMessage(error, 'Failed to load the history')}</Notice>;
  if (!data) return <Loading label="Loading history..." />;
  if (data.total === 0) return <p className="text-sm text-muted-foreground">This check has not run yet.</p>;

  const lastPage = Math.max(0, Math.ceil(data.total / PAGE_SIZE) - 1);
  return (
    <div className="space-y-3">
      <ul aria-label="Run history" className="divide-y divide-border">
        {data.runs.map((run) => (
          <li key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <StatusBadge status={run.status} />
            <span className="min-w-0 flex-1 break-words text-foreground">{run.message}</span>
            <span className="text-xs text-muted-foreground">
              <time dateTime={run.createdAt}>{new Date(run.createdAt).toLocaleString()}</time>, {run.durationMs} ms,{' '}
              {run.executedBy ? `${run.executedBy.firstName} ${run.executedBy.lastName}` : 'deleted user'}
            </span>
          </li>
        ))}
      </ul>
      {lastPage > 0 && (
        <nav aria-label="History pages" className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <Button variant="outline" size="xs" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Newer
          </Button>
          Page {page + 1} of {lastPage + 1}
          <Button variant="outline" size="xs" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
            Older
          </Button>
        </nav>
      )}
    </div>
  );
}
