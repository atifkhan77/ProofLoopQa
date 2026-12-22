import type { ExecutionStatus } from '@/lib/api/automation';
import type { Ratio } from '@/lib/api/dashboard';

export const formatPercent = ({ percent }: Ratio): string => (percent === null ? 'No data' : `${percent}%`);

/** "test_case.drafts_saved" -> "Test case drafts saved" */
export function describeAction(action: string): string {
  const words = action.replace(/[._]/g, ' ').replace(/\b(jira|api)\b/g, (word) => (word === 'api' ? 'API' : 'Jira'));
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const RUN_LABEL: Record<ExecutionStatus, string> = {
  PENDING: 'Queued',
  RUNNING: 'Running',
  PASSED: 'Passed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};
