import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import AddTestCasesDialog from '@/components/test-cycles/AddTestCasesDialog';
import CycleHeader from '@/components/test-cycles/CycleHeader';
import ExecutionList from '@/components/test-cycles/ExecutionList';
import ExecutionPanel from '@/components/test-cycles/ExecutionPanel';
import { isCycleOpen } from '@/components/test-cycles/cycle-display';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { getTestCycle, recordBulkResults, recordExecution, removeTestCaseFromCycle, type TestCycle } from '@/lib/api/test-cycles';
import { canDeleteTestCycle, canManageTestCycles } from '@/lib/permissions';

export default function TestCycleDetailPage() {
  const { cycleId = '' } = useParams<{ cycleId: string }>();
  const [version, setVersion] = useState(0);
  const load = useCallback(() => getTestCycle(cycleId), [cycleId]);
  const { data: cycle, error } = useLoad(load, version);

  if (error) {
    return (
      <div className="space-y-4">
        <Link to="/test-cycles" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to Test Cycles
        </Link>
        <ErrorAlert message={getApiErrorMessage(error, 'Failed to load test cycle')} />
      </div>
    );
  }
  // After a clone the URL already names the new cycle while the old one is still loaded.
  if (!cycle || cycle.id !== cycleId) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading execution runner">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  return <CycleRunner key={cycle.id} cycle={cycle} onChanged={() => setVersion((current) => current + 1)} />;
}

function CycleRunner({ cycle, onChanged }: { cycle: TestCycle; onChanged: () => void }) {
  const { user } = useAuth();
  const [openId, setOpenId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executions = cycle.executions ?? [];
  const execution = executions.find(({ id }) => id === openId) ?? executions[0];
  const canManage = canManageTestCycles(user?.role);
  const isOpen = isCycleOpen(cycle.status);

  /** Reloads after a conflict as well, so the user sees the result that someone else saved. */
  const save = async (action: () => Promise<unknown>): Promise<boolean> => {
    setIsRecording(true);
    setError(null);
    try {
      await action();
      onChanged();
      return true;
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to record execution result'));
      if ([404, 409].includes(getApiStatus(err) ?? 0)) onChanged();
      return false;
    } finally {
      setIsRecording(false);
    }
  };

  return (
    <div className="space-y-6">
      <CycleHeader
        cycle={cycle}
        canManage={canManage}
        canDelete={canDeleteTestCycle(user?.role)}
        onAddTestCases={() => setIsAdding(true)}
        onChanged={onChanged}
        onError={setError}
      />
      {error && <ErrorAlert message={error} />}

      <div className="flex flex-col items-start gap-6 lg:flex-row">
        <ExecutionList
          executions={executions}
          openId={execution?.id ?? null}
          canRecord={canManage && isOpen}
          isBusy={isRecording}
          onOpen={setOpenId}
          onBulkRecord={(chosen, status) =>
            save(() => recordBulkResults(cycle.id, { status, executions: chosen.map(({ id, updatedAt }) => ({ id, updatedAt })) }))
          }
        />
        {execution ? (
          <ExecutionPanel
            key={execution.id}
            cycle={cycle}
            execution={execution}
            canManage={canManage}
            isOpen={isOpen}
            isRecording={isRecording}
            onRecord={(status, notes) => save(() => recordExecution(execution.id, { status, notes, updatedAt: execution.updatedAt }))}
            onRemove={async () => {
              await removeTestCaseFromCycle(cycle.id, execution.testCase.id);
              onChanged();
            }}
            onChanged={onChanged}
          />
        ) : (
          <p className="flex h-64 w-full flex-1 items-center justify-center rounded-xl border border-dashed border-border text-sm text-sidebar-foreground">
            Add test cases to start the execution.
          </p>
        )}
      </div>
      {isAdding && <AddTestCasesDialog cycle={cycle} onClose={() => setIsAdding(false)} onAdded={onChanged} />}
    </div>
  );
}
