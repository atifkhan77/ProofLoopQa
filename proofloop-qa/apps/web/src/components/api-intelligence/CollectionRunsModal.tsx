import { useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getCollectionRun,
  getCollectionRuns,
  type CollectionRun,
  type CollectionRunDetail,
  type Page,
} from '@/lib/api/api-intelligence';
import { getApiErrorMessage } from '@/lib/api-error';
import AssertionResults from './AssertionResults';
import { METHOD_COLORS } from './method-colors';
import Modal, { ErrorNote } from './Modal';
import Pager from './Pager';
import { formatTime, statusColor } from './styles';

const PAGE_SIZE = 10;
const POLL_INTERVAL_MS = 1000;

interface CollectionRunsModalProps {
  collectionId: string;
  /** Run to show first; null = the list. */
  initialRunId: string | null;
  onClose: () => void;
}

export default function CollectionRunsModal({ collectionId, initialRunId, onClose }: CollectionRunsModalProps) {
  const [runId, setRunId] = useState(initialRunId);
  return (
    <Modal title={runId ? 'Collection run' : 'Run history'} onClose={onClose} className="max-w-2xl">
      {runId ? (
        <RunResult key={runId} runId={runId} onBack={() => setRunId(null)} />
      ) : (
        <RunList collectionId={collectionId} onOpen={setRunId} />
      )}
    </Modal>
  );
}

const Loading = () => (
  <div role="status" aria-label="Loading runs" className="flex justify-center p-6">
    <Loader2 className="h-5 w-5 animate-spin text-primary" />
  </div>
);

const counts = (run: CollectionRun) => `${run.passedCount} passed, ${run.failedCount} failed`;

function RunList({ collectionId, onOpen }: { collectionId: string; onOpen: (runId: string) => void }) {
  const [page, setPage] = useState<Page<CollectionRun> | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCollectionRuns(collectionId, PAGE_SIZE, offset)
      .then((result) => !cancelled && setPage(result))
      .catch((err: unknown) => !cancelled && setError(getApiErrorMessage(err, 'Failed to load the run history')));
    return () => {
      cancelled = true;
    };
  }, [collectionId, offset]);

  if (error) return <ErrorNote message={error} />;
  if (!page) return <Loading />;
  if (page.total === 0) return <p className="py-6 text-center text-sm text-sidebar-foreground">This collection has not been run yet.</p>;
  return (
    <>
      <ul aria-label="Collection runs" className="divide-y divide-border rounded-lg border border-border">
        {page.items.map((run) => (
          <li key={run.id}>
            <button
              type="button"
              onClick={() => onOpen(run.id)}
              className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-left text-xs text-sidebar-foreground hover:bg-sidebar-accent"
            >
              <span className={`font-bold ${statusColor(run.status)}`}>{run.status}</span>
              <span>{counts(run)}</span>
              {run.environment && <span>{run.environment.name}</span>}
              {run.triggeredBy && <span>{run.triggeredBy.firstName} {run.triggeredBy.lastName}</span>}
              <time dateTime={run.startedAt} className="ml-auto">{formatTime(run.startedAt)}</time>
            </button>
          </li>
        ))}
      </ul>
      <Pager offset={offset} pageSize={PAGE_SIZE} total={page.total} onChange={setOffset} />
    </>
  );
}

/** Loads the run and keeps polling until it is finished. */
function useCollectionRun(runId: string) {
  const [run, setRun] = useState<CollectionRunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const latest = await getCollectionRun(runId);
        if (cancelled) return;
        setRun(latest);
        if (latest.status === 'RUNNING') timer = setTimeout(() => void load(), POLL_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) setError(getApiErrorMessage(err, 'Failed to load the run'));
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [runId]);

  return { run, error };
}

function RunResult({ runId, onBack }: { runId: string; onBack: () => void }) {
  const { run, error } = useCollectionRun(runId);
  const wasInterrupted = run?.status === 'FAILED' && run.failedCount === 0;

  return (
    <div className="space-y-4">
      <Button type="button" size="sm" variant="ghost" onClick={onBack}>
        <ArrowLeft aria-hidden="true" /> All runs
      </Button>
      {error && <ErrorNote message={error} />}
      {!run && !error && <Loading />}
      {run && (
        <>
          <p role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-sidebar-foreground">
            <span className={`font-bold ${statusColor(run.status)}`}>{run.status}</span>
            <span>{counts(run)}</span>
            {run.environment && <span>{run.environment.name}</span>}
            <span>{formatTime(run.startedAt)}</span>
          </p>
          {wasInterrupted && <p className="text-sm text-sidebar-foreground">The run was interrupted before it finished.</p>}
          <ol aria-label="Run results" className="space-y-2">
            {run.executions.map((e) => (
              <li key={e.id} className="rounded-lg border border-border bg-background p-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={`text-xs font-bold ${statusColor(e.status)}`}>{e.status}</span>
                  <span className={`text-xs font-bold ${METHOD_COLORS[e.request.method]}`}>{e.request.method}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">{e.request.name}</span>
                  <span className="font-mono text-xs text-sidebar-foreground">
                    {e.statusCode ? `HTTP ${e.statusCode} · ${e.responseTime} ms` : 'No response'}
                  </span>
                </div>
                {e.errorMessage && <p className="mt-2 break-words font-mono text-xs text-red-500">{e.errorMessage}</p>}
                {!!e.assertionResults?.length && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-sidebar-foreground">Assertion details</summary>
                    <div className="mt-2"><AssertionResults results={e.assertionResults} /></div>
                  </details>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
