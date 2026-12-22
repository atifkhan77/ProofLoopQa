import { STATUS_LABELS } from '@/components/defects/defect-format';
import type { DefectSyncResponse, SyncOutcome, SyncResult } from '@/lib/api/integrations';
import type { NoticeContent } from './Notice';

export function describeDefectSync(bugId: string, result: DefectSyncResponse): string {
  if (result.created) return `${bugId}: Jira issue ${result.jiraTicketId} created`;
  if (!result.outcome || !result.status) return `${bugId} is linked to ${result.jiraTicketId}`;
  const status = STATUS_LABELS[result.status];
  const messages: Record<SyncOutcome, string> = {
    applied: `status changed to ${status} (Jira: ${result.jiraStatus})`,
    in_sync: `status matches Jira (${result.jiraStatus})`,
    different: `Jira says ${result.jiraStatus}, the defect stays ${status}`,
    local_newer: `stays ${status}: its status was changed here after the last change in Jira`,
    unmapped: `the Jira status ${result.jiraStatus} has no matching defect status`,
    failed: result.error ?? 'could not be synchronized',
  };
  return `${bugId}: ${messages[result.outcome]}`;
}

export function summarizeSync(results: readonly SyncResult[], stoppedReason: string | null): NoticeContent {
  const count = (outcome: SyncOutcome) => results.filter((result) => result.outcome === outcome).length;
  const parts = [
    `${results.length - count('failed')} checked`,
    `${count('applied')} updated`,
    ...(count('local_newer') ? [`${count('local_newer')} kept because the local status is newer`] : []),
    ...(count('different') ? [`${count('different')} differ from Jira`] : []),
    ...(count('failed') ? [`${count('failed')} failed`] : []),
  ];
  const summary = `Jira sync: ${parts.join(', ')}.`;
  return { success: stoppedReason === null && count('failed') === 0, message: stoppedReason ? `${summary} Stopped: ${stoppedReason}` : summary };
}
