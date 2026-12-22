import { useCallback, useState } from 'react';
import { Loader2, PlayCircle, Plus, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  deleteDatabaseCheck,
  getDatabaseChecks,
  runAllDatabaseChecks,
  runDatabaseCheck,
  type CheckInput,
  type DatabaseCheck,
  type RunAllResult,
} from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { panelClass } from './check-display';
import CheckBuilderDialog from './CheckBuilderDialog';
import CheckFormDialog from './CheckFormDialog';
import CheckItem from './CheckItem';
import { EmptyState, Loading, Notice } from './Notice';
import { useLoad } from './use-load';

interface ChecksPanelProps {
  environmentId: string;
  canEdit: boolean;
  hasConnection: boolean;
}

type OpenDialog = { type: 'builder' } | { type: 'form'; checkId?: string; initial: Partial<CheckInput> } | { type: 'delete'; check: DatabaseCheck };

const summaryText = ({ passed, failed, errors, skipped }: RunAllResult) =>
  `${passed} passed, ${failed} failed, ${errors} could not be evaluated${skipped > 0 ? `, ${skipped} not run (time limit reached)` : ''}.`;

export default function ChecksPanel({ environmentId, canEdit, hasConnection }: ChecksPanelProps) {
  const [version, setVersion] = useState(0);
  const load = useCallback(() => getDatabaseChecks(environmentId), [environmentId]);
  const { data: checks, error } = useLoad(load, version);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  /** ID of the running check, or 'all'. */
  const [running, setRunning] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RunAllResult | null>(null);

  const reload = () => setVersion((current) => current + 1);
  const closeDialog = () => setDialog(null);
  const canRun = hasConnection && running === null;

  const run = async (target: string, action: () => Promise<RunAllResult | null>) => {
    setRunning(target);
    setRunError(null);
    setSummary(null);
    try {
      setSummary(await action());
      reload();
    } catch (err) {
      setRunError(getApiErrorMessage(err, 'Failed to run'));
    } finally {
      setRunning(null);
    }
  };
  const runOne = (checkId: string) =>
    run(checkId, async () => {
      await runDatabaseCheck(checkId);
      return null;
    });

  return (
    <section aria-label="Saved checks" className={`${panelClass} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">Saved checks</h2>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!hasConnection} onClick={() => setDialog({ type: 'builder' })}>
              <Wand2 aria-hidden="true" /> Build a check
            </Button>
            <Button variant="outline" size="sm" onClick={() => setDialog({ type: 'form', initial: {} })}>
              <Plus aria-hidden="true" /> New check
            </Button>
            <Button size="sm" disabled={!canRun || !checks?.length} onClick={() => void run('all', () => runAllDatabaseChecks(environmentId))}>
              {running === 'all' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PlayCircle aria-hidden="true" />} Run all
            </Button>
          </div>
        )}
      </div>

      {runError && <Notice tone="error">{runError}</Notice>}
      {summary && (
        <p role="status" className="text-sm font-medium text-foreground">
          {summaryText(summary)}
        </p>
      )}
      {error !== null && <Notice tone="error">{getApiErrorMessage(error, 'Failed to load the checks')}</Notice>}
      {!checks && error === null && <Loading label="Loading checks..." />}
      {checks?.length === 0 && (
        <EmptyState>
          No checks yet.{canEdit && ' A check runs a read-only query and compares the result with what you expect, for example that no order lacks a customer.'}
        </EmptyState>
      )}
      {checks && checks.length > 0 && (
        <ul className="space-y-3">
          {checks.map((check) => (
            <CheckItem
              key={check.id}
              check={check}
              canEdit={canEdit}
              canRun={canRun}
              isRunning={running === check.id}
              version={version}
              onRun={() => void runOne(check.id)}
              onEdit={() => setDialog({ type: 'form', checkId: check.id, initial: check })}
              onDelete={() => setDialog({ type: 'delete', check })}
            />
          ))}
        </ul>
      )}

      {dialog?.type === 'builder' && (
        <CheckBuilderDialog environmentId={environmentId} onBuilt={(initial) => setDialog({ type: 'form', initial })} onClose={closeDialog} />
      )}
      {dialog?.type === 'form' && (
        <CheckFormDialog environmentId={environmentId} checkId={dialog.checkId} initial={dialog.initial} onSaved={reload} onClose={closeDialog} />
      )}
      <ConfirmDialog
        open={dialog?.type === 'delete'}
        title="Delete check?"
        description={dialog?.type === 'delete' ? `This deletes "${dialog.check.name}" and its run history.` : ''}
        onConfirm={async () => {
          if (dialog?.type !== 'delete') return;
          await deleteDatabaseCheck(dialog.check.id);
          reload();
        }}
        onClose={closeDialog}
      />
    </section>
  );
}
