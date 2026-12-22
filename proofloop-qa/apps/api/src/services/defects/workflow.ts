import { DEFECT_STATUSES } from '../../validations/defect.validation';

export type DefectStatus = (typeof DEFECT_STATUSES)[number];

/**
 * Allowed next states. Closing is possible from every active state (duplicates and "won't fix"
 * never pass through review); a closed defect can only be reopened.
 */
export const DEFECT_TRANSITIONS: Readonly<Record<DefectStatus, readonly DefectStatus[]>> = {
  OPEN: ['IN_PROGRESS', 'CLOSED'],
  IN_PROGRESS: ['OPEN', 'IN_REVIEW', 'CLOSED'],
  IN_REVIEW: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: ['OPEN'],
};

export const ACTIVE_STATUSES = DEFECT_STATUSES.filter((status) => status !== 'CLOSED');

const isStatus = (value: string): value is DefectStatus => Object.hasOwn(DEFECT_TRANSITIONS, value);

export const allowedTransitions = (from: string): readonly DefectStatus[] => (isStatus(from) ? DEFECT_TRANSITIONS[from] : []);

/** Keeping the current status is always allowed: edit forms send every field. */
export const canTransition = (from: string, to: DefectStatus): boolean => from === to || allowedTransitions(from).includes(to);

export const isReopen = (from: string, to: string): boolean => from === 'CLOSED' && to !== 'CLOSED';

/** closedAt after a move: set on close, cleared on reopen, untouched otherwise. */
export function closedAtAfter(from: string | null, to: string, current: Date | null, now: Date): Date | null {
  if (to !== 'CLOSED') return null;
  return from === 'CLOSED' ? current : now;
}
