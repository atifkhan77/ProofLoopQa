import { useEffect, useState } from 'react';
import { History, Loader2 } from 'lucide-react';
import { getApiExecution, getRequestExecutions, type ApiExecution, type ApiExecutionSummary, type Page } from '@/lib/api/api-intelligence';
import { getApiErrorMessage } from '@/lib/api-error';
import Pager from './Pager';
import { formatTime, statusColor } from './styles';

const PAGE_SIZE = 10;

interface RequestHistoryProps {
  /** Mount with key={requestId}: paging starts over for another request. */
  requestId: string;
  /** Changes when a new execution was recorded. */
  refreshKey: string | undefined;
  onOpen: (execution: ApiExecution) => void;
}

export default function RequestHistory({ requestId, refreshKey, onOpen }: RequestHistoryProps) {
  const [page, setPage] = useState<Page<ApiExecutionSummary> | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRequestExecutions(requestId, PAGE_SIZE, offset)
      .then((result) => {
        if (cancelled) return;
        setPage(result);
        setError(null);
      })
      .catch((err: unknown) => !cancelled && setError(getApiErrorMessage(err, 'Failed to load the execution history')));
    return () => {
      cancelled = true;
    };
  }, [requestId, offset, refreshKey]);

  const open = async (id: string) => {
    try {
      onOpen(await getApiExecution(id));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load the execution'));
    }
  };

  return (
    <section aria-label="Execution history" className="border-t border-border p-6">
      <h3 className="mb-3 flex items-center text-sm font-semibold text-foreground">
        <History className="mr-2 h-4 w-4" aria-hidden="true" /> Execution history
      </h3>
      {error && <p role="alert" className="mb-2 text-sm text-red-500">{error}</p>}
      {!page && !error && <Loader2 className="h-4 w-4 animate-spin text-primary" role="img" aria-label="Loading history" />}
      {page?.total === 0 && <p className="text-sm text-sidebar-foreground">This request has not been run yet.</p>}
      {page && page.items.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {page.items.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => void open(e.id)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-left font-mono text-xs text-sidebar-foreground hover:bg-sidebar-accent"
              >
                <span className={`font-bold ${statusColor(e.status)}`}>{e.status}</span>
                <span>{e.statusCode ? `HTTP ${e.statusCode}` : 'No response'}</span>
                <span>{e.responseTime} ms</span>
                {e.environment && <span>{e.environment.name}</span>}
                <time dateTime={e.createdAt} className="ml-auto">{formatTime(e.createdAt)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
      {page && <Pager offset={offset} pageSize={PAGE_SIZE} total={page.total} onChange={setOffset} />}
    </section>
  );
}
