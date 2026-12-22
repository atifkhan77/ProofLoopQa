import { useState } from 'react';
import { AlertCircle, Bug, Loader2, Trash2 } from 'lucide-react';
import ManageDefectModal from '@/components/defects/ManageDefectModal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import type { ExecutionStatus, TestCycle, TestExecution } from '@/lib/api/test-cycles';
import { RESULT_DISPLAY } from './cycle-display';
import ExecutionDetails from './ExecutionDetails';

const ACTIONS: ReadonlyArray<{ status: ExecutionStatus; label: string }> = [
  { status: 'PASSED', label: 'Mark as Passed' },
  { status: 'FAILED', label: 'Mark as Failed' },
  { status: 'BLOCKED', label: 'Blocked' },
  { status: 'SKIPPED', label: 'Skip' },
];

interface ExecutionPanelProps {
  cycle: TestCycle;
  execution: TestExecution;
  /** The user's role allows changes. */
  canManage: boolean;
  /** The cycle is open, so results can change. */
  isOpen: boolean;
  isRecording: boolean;
  onRecord: (status: ExecutionStatus, notes: string) => Promise<boolean>;
  onRemove: () => Promise<void>;
  onChanged: () => void;
}

/** Mount with key={execution.id}: the notes belong to one execution. */
export default function ExecutionPanel({ cycle, execution, canManage, isOpen, isRecording, onRecord, onRemove, onChanged }: ExecutionPanelProps) {
  const [notes, setNotes] = useState(execution.notes ?? '');
  const [offersDefect, setOffersDefect] = useState(false);
  const [dialog, setDialog] = useState<'defect' | 'remove' | null>(null);
  const { testCase } = execution;
  const canRecord = canManage && isOpen;

  const record = async (status: ExecutionStatus) => {
    if (await onRecord(status, notes)) setOffersDefect(status === 'FAILED');
  };

  return (
    <section aria-label="Test execution" className="w-full min-w-0 flex-1 space-y-6 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-6">
      {offersDefect && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-500" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-foreground">Execution Failed</p>
              <p className="text-xs text-foreground">Would you like to log a defect for test case {testCase.tcId}?</p>
            </div>
          </div>
          <Button size="sm" onClick={() => setDialog('defect')}>
            <Bug aria-hidden="true" /> Log Defect Now
          </Button>
        </div>
      )}

      {canManage && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setDialog('defect')}>
            <Bug aria-hidden="true" /> Log Defect
          </Button>
          {isOpen && (
            <Button size="sm" variant="outline" onClick={() => setDialog('remove')}>
              <Trash2 aria-hidden="true" /> Remove from cycle
            </Button>
          )}
        </div>
      )}

      <ExecutionDetails execution={execution} />

      <div className="space-y-4 rounded-xl border border-border bg-sidebar-accent/20 p-4">
        <h3 className="text-sm font-bold text-foreground">Record Test Execution Result</h3>
        {!isOpen && <p className="text-xs text-foreground">Results are locked because this cycle is finished.{canManage && ' Set its status to In Progress to change them.'}</p>}
        <div>
          <label htmlFor="exec-notes" className="mb-1 block text-xs font-medium text-foreground">
            Execution Notes / Observations (Optional)
          </label>
          <textarea
            id="exec-notes"
            rows={2}
            maxLength={10_000}
            readOnly={!canRecord || isRecording}
            placeholder={canRecord ? 'Notes on actual outcome, build environment, or logs...' : 'No notes'}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-md border border-border bg-sidebar px-3 py-2 text-xs text-foreground placeholder:text-sidebar-foreground focus:border-primary focus:outline-none"
          />
        </div>
        {canRecord && (
          <div className="flex flex-wrap items-center gap-2">
            {ACTIONS.map(({ status, label }) => {
              const { Icon, icon } = RESULT_DISPLAY[status];
              return (
                <Button key={status} size="sm" variant="outline" disabled={isRecording} onClick={() => void record(status)}>
                  <Icon className={icon} aria-hidden="true" /> {label}
                </Button>
              );
            })}
            {execution.status !== 'PENDING' && (
              <Button size="sm" variant="ghost" disabled={isRecording} onClick={() => void record('PENDING')}>
                Reset result
              </Button>
            )}
            {isRecording && <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving result" />}
          </div>
        )}
        {execution.executedAt && (
          <p className="border-t border-border/50 pt-2 text-xs text-sidebar-foreground">
            Last executed on {new Date(execution.executedAt).toLocaleString()}
            {execution.executedBy && ` by ${execution.executedBy.firstName} ${execution.executedBy.lastName}`}
          </p>
        )}
      </div>

      <ManageDefectModal
        projectId={cycle.projectId}
        isOpen={dialog === 'defect'}
        onClose={() => setDialog(null)}
        onSuccess={() => {
          setOffersDefect(false);
          setDialog(null);
          onChanged();
        }}
        initialValues={{
          bugId: '',
          title: `[Test Cycle ${cycle.cycleId}] ${testCase.title} Failed`,
          description: `Test Case ${testCase.tcId} failed during execution in cycle "${cycle.name}".\n\nExecution Notes:\n${notes || 'No notes provided.'}`,
          stepsToReproduce: (testCase.steps ?? []).map((s) => `${s.stepNumber}. ${s.action} -> Expected: ${s.expectedResult}`).join('\n'),
          severity: 'HIGH',
          testCaseId: testCase.id,
          testExecutionId: execution.id,
        }}
      />
      <ConfirmDialog
        open={dialog === 'remove'}
        title={`Remove ${testCase.tcId} from ${cycle.cycleId}?`}
        description="Its result and notes in this cycle are deleted. The test case and linked defects are kept."
        confirmLabel="Remove"
        onConfirm={onRemove}
        onClose={() => setDialog(null)}
      />
    </section>
  );
}
