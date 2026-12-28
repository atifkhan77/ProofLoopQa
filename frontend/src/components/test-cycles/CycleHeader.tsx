import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowLeft, Copy, GitCompare, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { cloneTestCycle, deleteTestCycle, rerunFailedTests, updateTestCycle, type CycleStatus, type TestCycle } from '@/lib/api/test-cycles';
import { CYCLE_STATUS_LABELS, isCycleOpen } from './cycle-display';
import CycleProgress from './CycleProgress';
import CycleStatusBadge from './CycleStatusBadge';

interface CycleHeaderProps {
  cycle: TestCycle;
  canManage: boolean;
  canDelete: boolean;
  onAddTestCases: () => void;
  onChanged: () => void;
  onError: (message: string | null) => void;
}

export default function CycleHeader({ cycle, canManage, canDelete, onAddTestCases, onChanged, onError }: CycleHeaderProps) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState<'complete' | 'delete' | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const listPath = `/projects/${cycle.projectId}/test-cycles`;

  const run = async (action: () => Promise<void>, failure: string) => {
    setIsBusy(true);
    onError(null);
    try {
      await action();
    } catch (err) {
      onError(getApiErrorMessage(err, failure));
    } finally {
      setIsBusy(false);
    }
  };
  const setStatus = async (status: CycleStatus) => {
    await updateTestCycle(cycle.id, { status });
    onChanged();
  };
  const changeStatus = (status: CycleStatus) => {
    if (status === 'COMPLETED' && cycle.stats.pendingCount > 0) setConfirming('complete');
    else void run(() => setStatus(status), 'Failed to update cycle status');
  };
  const copy = (create: (id: string) => Promise<TestCycle>, failure: string) =>
    void run(async () => {
      const created = await create(cycle.id);
      await navigate(`/test-cycles/${created.id}`);
    }, failure);

  return (
    <div className="space-y-4">
      <Link to={listPath} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to Test Cycles
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-sm font-bold text-sidebar-foreground">{cycle.cycleId}</span>
            <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-foreground">{cycle.name}</h1>
            <CycleStatusBadge status={cycle.status} />
            {cycle.environment && <span className="rounded bg-sidebar-accent px-2 py-0.5 text-xs text-sidebar-foreground">{cycle.environment.name}</span>}
          </div>
          {cycle.description && <p className="mt-1 text-sm text-sidebar-foreground">{cycle.description}</p>}
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <label htmlFor="cycle-status-select" className="text-xs font-medium text-sidebar-foreground">
              Cycle Status:
            </label>
            <select
              id="cycle-status-select"
              value={cycle.status}
              disabled={isBusy}
              onChange={(event) => changeStatus(event.target.value as CycleStatus)}
              className="rounded-md border border-border bg-sidebar px-3 py-1.5 text-xs font-semibold text-foreground focus:border-primary focus:outline-none"
            >
              {[cycle.status, ...(cycle.allowedTransitions ?? [])].map((status) => (
                <option key={status} value={status}>
                  {CYCLE_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {canManage && isCycleOpen(cycle.status) && (
          <Button size="sm" variant="outline" disabled={isBusy} onClick={onAddTestCases}>
            <Plus aria-hidden="true" /> Add test cases
          </Button>
        )}
        {canManage && (
          <>
            <Button size="sm" variant="outline" disabled={isBusy || cycle.stats.totalCount === 0} onClick={() => copy(cloneTestCycle, 'Failed to clone the cycle')}>
              <Copy aria-hidden="true" /> Clone
            </Button>
            <Button size="sm" variant="outline" disabled={isBusy || cycle.stats.failedCount === 0} onClick={() => copy(rerunFailedTests, 'Failed to create the re-run')}>
              <RotateCcw aria-hidden="true" /> Re-run failed ({cycle.stats.failedCount})
            </Button>
          </>
        )}
        <Button asChild size="sm" variant="outline">
          <Link to={`/projects/${cycle.projectId}/regression?view=compare&target=${cycle.id}`}>
            <GitCompare aria-hidden="true" /> Compare
          </Link>
        </Button>
        {canDelete && (
          <Button size="sm" variant="outline" disabled={isBusy} onClick={() => setConfirming('delete')}>
            <Trash2 aria-hidden="true" /> Delete cycle
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-border bg-sidebar p-4 shadow-sm">
        <CycleProgress stats={cycle.stats} />
      </div>

      <ConfirmDialog
        open={confirming === 'complete'}
        title={`Complete ${cycle.cycleId}?`}
        description={`${cycle.stats.pendingCount} of ${cycle.stats.totalCount} test cases have no result. They stay pending, and results are locked until the cycle is reopened.`}
        confirmLabel="Complete cycle"
        onConfirm={() => setStatus('COMPLETED')}
        onClose={() => setConfirming(null)}
      />
      <ConfirmDialog
        open={confirming === 'delete'}
        title={`Delete ${cycle.cycleId}?`}
        description={`This also deletes its ${cycle.stats.executedCount} recorded results, which count for flakiness, regressions and the quality gate. Linked defects are kept.`}
        onConfirm={async () => {
          await deleteTestCycle(cycle.id);
          await navigate(listPath);
        }}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}
