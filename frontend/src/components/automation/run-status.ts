import type { AutomationExecution, ExecutionStatus } from '@/lib/api/automation';

export const RUN_STATUSES: ExecutionStatus[] = ['PENDING', 'RUNNING', 'PASSED', 'FAILED', 'CANCELLED'];

export const isActive = (run: Pick<AutomationExecution, 'status'>): boolean => run.status === 'PENDING' || run.status === 'RUNNING';

/** Finished runs have results; a cancelled one has a log only if it had started. */
export const hasDetails = (run: AutomationExecution): boolean =>
  run.status === 'PASSED' || run.status === 'FAILED' || (run.status === 'CANCELLED' && run.startTime !== null);

export function runDuration(run: AutomationExecution): string | null {
  if (!run.startTime || !run.endTime) return null;
  return `${Math.round((Date.parse(run.endTime) - Date.parse(run.startTime)) / 1000)}s`;
}
