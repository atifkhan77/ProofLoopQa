import { canTransition, DEFECT_TRANSITIONS, type DefectStatus } from '../defects/workflow';

/**
 * Jira status names are free text and differ per project; the status CATEGORY is fixed. Mapping:
 *
 *   Jira category            key             ProofLoop status
 *   To Do                    new             OPEN
 *   In Progress              indeterminate   IN_PROGRESS (IN_REVIEW is kept: Jira has no such category)
 *   Done                     done            CLOSED
 *   No Category / unknown    undefined, ...  never changes the defect
 */
const CATEGORY_STATUS: Readonly<Record<string, DefectStatus>> = {
  new: 'OPEN',
  indeterminate: 'IN_PROGRESS',
  done: 'CLOSED',
};

export interface JiraIssueStatus {
  /** Display name, e.g. "Ready for QA". */
  name: string;
  categoryKey: string;
  /** Last move to another category; null when Jira does not say (Jira Server). */
  categoryChangedAt: Date | null;
}

export interface LocalStatus {
  status: string;
  /** Last change made in ProofLoop, not counting changes taken over from Jira. */
  statusChangedAt: Date;
  lastSyncedAt: Date | null;
}

export type StatusOutcome = 'in_sync' | 'unmapped' | 'local_newer' | 'different' | 'applied';

export function mappedStatus(current: string, categoryKey: string): DefectStatus | null {
  if (!Object.hasOwn(CATEGORY_STATUS, categoryKey)) return null;
  if (categoryKey === 'indeterminate' && current === 'IN_REVIEW') return 'IN_REVIEW';
  return CATEGORY_STATUS[categoryKey];
}

/** Without a date from Jira, a local change since the last sync counts as newer. */
function isLocalNewer(local: LocalStatus, remote: JiraIssueStatus): boolean {
  const reference = remote.categoryChangedAt ?? local.lastSyncedAt;
  return reference === null || local.statusChangedAt.getTime() > reference.getTime();
}

/**
 * Moves the defect workflow allows from one status to another. Jira can jump (Done to In Progress);
 * the workflow then takes the step in between, so that history and reopen counts stay correct.
 */
export function workflowPath(from: string, to: DefectStatus): DefectStatus[] {
  if (canTransition(from, to)) return [to];
  const steps = Object.hasOwn(DEFECT_TRANSITIONS, from) ? DEFECT_TRANSITIONS[from as DefectStatus] : [];
  const via = steps.find((step) => canTransition(step, to));
  return via ? [via, to] : [];
}

export interface StatusDecision {
  outcome: StatusOutcome;
  /** Moves to make, in order. Empty unless the outcome is "applied". */
  path: DefectStatus[];
}

export function decideStatus(local: LocalStatus, remote: JiraIssueStatus, apply: boolean): StatusDecision {
  const target = mappedStatus(local.status, remote.categoryKey);
  if (target === null) return { outcome: 'unmapped', path: [] };
  if (target === local.status) return { outcome: 'in_sync', path: [] };
  if (!apply) return { outcome: 'different', path: [] };
  if (isLocalNewer(local, remote)) return { outcome: 'local_newer', path: [] };
  const path = workflowPath(local.status, target);
  return path.length > 0 ? { outcome: 'applied', path } : { outcome: 'different', path };
}
