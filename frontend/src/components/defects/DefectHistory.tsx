import { useCallback, useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDefectHistory, type DefectHistoryEntry } from '@/lib/api/defects';
import { formatDateTime, fullName, SEVERITY_LABELS, STATUS_LABELS } from './defect-format';
import { useItemPages } from './use-item-pages';

const PAGE_SIZE = 20;

const ACTION_LABELS: Record<string, string> = {
  'defect.created': 'reported the defect',
  'defect.updated': 'updated the defect',
  'defect.reopened': 'reopened the defect',
  'defect.comment_added': 'added a comment',
  'defect.comment_edited': 'edited a comment',
  'defect.comment_deleted': 'deleted a comment',
  'defect.root_cause_analysed': 'analysed the root cause',
  'defect.jira_linked': 'linked a Jira issue',
  'defect.jira_status_pulled': 'pulled the status from Jira',
};

const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  stepsToReproduce: 'Steps to reproduce',
  severity: 'Severity',
  status: 'Status',
  assignee: 'Assignee',
  jiraStatus: 'Jira status',
  jiraTicketId: 'Jira issue',
};

const VALUE_LABELS: Record<string, string> = { ...SEVERITY_LABELS, ...STATUS_LABELS };

function valueText(field: string, value: string | null): string {
  if (value === null || value === '') return field === 'assignee' ? 'Unassigned' : 'empty';
  return field === 'severity' || field === 'status' ? (VALUE_LABELS[value] ?? value) : value;
}

function Change({ change }: { change: DefectHistoryEntry['changes'][number] }) {
  return (
    <li className="break-words">
      <span className="font-medium text-foreground">{FIELD_LABELS[change.field] ?? change.field}:</span>{' '}
      <span className="line-clamp-3 whitespace-pre-wrap">
        {valueText(change.field, change.from)} <span aria-hidden="true">→</span>
        <span className="sr-only"> changed to </span> {valueText(change.field, change.to)}
      </span>
    </li>
  );
}

/** Change history from the audit trail. `revision` changes whenever the defect was modified. */
export default function DefectHistory({ defectId, revision }: { defectId: string; revision: number }) {
  const load = useCallback((limit: number, offset: number) => getDefectHistory(defectId, limit, offset), [defectId]);
  const history = useItemPages(load, PAGE_SIZE);
  const { reload } = history;
  const reloadRef = useRef(reload);
  const shownRevision = useRef(revision);

  useEffect(() => {
    reloadRef.current = reload;
  });
  useEffect(() => {
    if (shownRevision.current === revision) return; // the list loads itself on mount
    shownRevision.current = revision;
    void reloadRef.current();
  }, [revision]);

  return (
    <section aria-labelledby="defect-history-title" className="space-y-3">
      <h3 id="defect-history-title" className="text-sm font-semibold text-foreground">History</h3>
      {history.isLoading && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading history" />}
      {history.hasFailed && <p role="alert" className="text-sm text-red-500">The history could not be loaded.</p>}
      {!history.isLoading && !history.hasFailed && history.total === 0 && (
        <p className="text-sm text-sidebar-foreground">No changes recorded.</p>
      )}
      <ol className="space-y-3 border-l border-border pl-4 text-sm text-sidebar-foreground">
        {history.items.map((entry) => (
          <li key={entry.id}>
            <span className="font-semibold text-foreground">{fullName(entry.user)}</span> {ACTION_LABELS[entry.action] ?? entry.action}{' '}
            <time dateTime={entry.createdAt} className="text-xs">{formatDateTime(entry.createdAt)}</time>
            {entry.changes.length > 0 && (
              <ul className="mt-1 space-y-1">
                {entry.changes.map((change) => <Change key={change.field} change={change} />)}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {history.hasMore && <Button variant="outline" size="sm" onClick={() => void history.showMore()}>Show older changes</Button>}
    </section>
  );
}
