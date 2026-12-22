import { useState } from 'react';
import { Loader2, AlertCircle, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cancelExecution, type AutomationExecution, type Environment, type RunFilters } from '@/lib/api/automation';
import RunRow from './RunRow';
import { RUN_STATUSES } from './run-status';
import { PAGE_SIZE, useRunHistory } from './use-run-history';

interface ExecutionHistoryProps {
  automationProjectId: string;
  /** Used for accessible names, e.g. "Run history for E2E Suite". */
  automationProjectName: string;
  environments: Environment[];
  canCancel: boolean;
  /** Changes when a run was triggered: the list loads again. */
  reloadKey: number;
}

const selectClass =
  'rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';
const pageButtonClass =
  'inline-flex items-center rounded-md border border-border px-2 py-1 font-medium text-foreground hover:bg-sidebar-accent disabled:opacity-50';

/** Run history of one automation project: filters, paging, live status and cancelling. */
export default function ExecutionHistory({ automationProjectId, automationProjectName, environments, canCancel, reloadKey }: ExecutionHistoryProps) {
  const [filters, setFilters] = useState<RunFilters>({});
  const [page, setPage] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<AutomationExecution | null>(null);
  const { runs, total, isLoading, error, isLive, refresh } = useRunHistory(automationProjectId, filters, page, reloadKey);

  const isFiltered = Object.values(filters).some(Boolean);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const changeFilter = (change: RunFilters) => {
    setFilters((current) => ({ ...current, ...change }));
    setPage(0);
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      await cancelExecution(cancelTarget.id);
    } finally {
      await refresh(); // also after a 409: the run finished in the meantime
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={`Filter runs of ${automationProjectName} by status`}
          value={filters.status ?? ''}
          onChange={(e) => changeFilter({ status: RUN_STATUSES.find((status) => status === e.target.value) })}
          className={selectClass}
        >
          <option value="">All statuses</option>
          {RUN_STATUSES.map((status) => (
            <option key={status} value={status}>{status}</option>
          ))}
        </select>
        <select
          aria-label={`Filter runs of ${automationProjectName} by environment`}
          value={filters.environmentId ?? ''}
          onChange={(e) => changeFilter({ environmentId: e.target.value || undefined })}
          className={selectClass}
        >
          <option value="">All environments</option>
          <option value="none">No environment</option>
          {environments.map((env) => (
            <option key={env.id} value={env.id}>{env.name}</option>
          ))}
        </select>
        {isLive && <span className="text-xs text-sidebar-foreground">Updating automatically</span>}
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={isLoading}
          aria-label={`Refresh run history for ${automationProjectName}`}
          className="ml-auto inline-flex items-center rounded-md px-2 py-1 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent disabled:opacity-50"
        >
          <RefreshCw className={`mr-1 h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" /> Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}

      {!runs && isLoading && (
        <div className="flex justify-center py-4" role="status" aria-label="Loading run history">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
        </div>
      )}

      {runs?.length === 0 && (
        <p className="py-3 text-center text-sm text-sidebar-foreground">{isFiltered ? 'No runs match these filters.' : 'No runs yet.'}</p>
      )}

      {runs && runs.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={`Run history for ${automationProjectName}`}>
          {runs.map((run) => (
            <RunRow key={run.id} run={run} onCancel={canCancel ? () => setCancelTarget(run) : undefined} />
          ))}
        </ul>
      )}

      {runs && (pageCount > 1 || page > 0) && (
        <nav className="flex items-center justify-between text-xs text-sidebar-foreground" aria-label={`Pages of run history for ${automationProjectName}`}>
          <button type="button" onClick={() => setPage(page - 1)} disabled={page === 0 || isLoading} className={pageButtonClass}>
            <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Newer
          </button>
          <span>Page {page + 1} of {pageCount} ({total} runs)</span>
          <button type="button" onClick={() => setPage(page + 1)} disabled={page + 1 >= pageCount || isLoading} className={pageButtonClass}>
            Older <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </nav>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        title={`Stop ${cancelTarget?.runId ?? 'run'}?`}
        description="The run is marked CANCELLED and its tests are stopped. Results collected so far are not saved."
        confirmLabel="Stop run"
        onConfirm={confirmCancel}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  );
}
