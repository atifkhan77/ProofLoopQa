import { useState } from 'react';
import { CircleStop } from 'lucide-react';
import type { AutomationExecution, ExecutionStatus } from '@/lib/api/automation';
import ExecutionDetails from './ExecutionDetails';
import { hasDetails, isActive, runDuration } from './run-status';

const STATUS_BADGE: Record<ExecutionStatus, string> = {
  PENDING: 'bg-yellow-500/10 text-yellow-500',
  RUNNING: 'bg-blue-500/10 text-blue-500',
  PASSED: 'bg-green-500/10 text-green-500',
  FAILED: 'bg-red-500/10 text-red-500',
  CANCELLED: 'bg-sidebar-accent text-sidebar-foreground',
};

interface RunRowProps {
  run: AutomationExecution;
  /** Omitted when the user may not cancel runs. */
  onCancel?: () => void;
}

export default function RunRow({ run, onCancel }: RunRowProps) {
  const [isOpen, setIsOpen] = useState(false);
  const took = runDuration(run);
  const showsDetails = hasDetails(run);
  const isFinished = run.status === 'PASSED' || run.status === 'FAILED';

  return (
    <li className="px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-foreground">{run.runId}</span>
          <span className={`rounded-sm px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[run.status]}`}>{run.status}</span>
          {isFinished && (
            <span className="text-xs text-sidebar-foreground">
              {run.passedCount} passed · {run.failedCount} failed · {run.skippedCount} skipped
              {took && ` · ${took}`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-sidebar-foreground">
          <span>{run.projectEnvironment?.name ?? 'No environment'}</span>
          <span>{run.trigger.replace('_', '/')}</span>
          <time dateTime={run.createdAt}>{new Date(run.createdAt).toLocaleString()}</time>
          {onCancel && isActive(run) && (
            <button type="button" onClick={onCancel} aria-label={`Stop ${run.runId}`} className="inline-flex items-center font-medium text-red-500 hover:underline">
              <CircleStop className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Stop
            </button>
          )}
          {showsDetails && (
            <button type="button" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} className="font-medium text-primary hover:underline">
              {isOpen ? 'Hide details' : 'Details'}
            </button>
          )}
        </div>
      </div>
      {isOpen && showsDetails && (
        <div className="mt-2">
          <ExecutionDetails executionId={run.id} />
        </div>
      )}
    </li>
  );
}
