export const TEST_CYCLE_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'ABORTED'] as const;
export type CycleStatus = (typeof TEST_CYCLE_STATUSES)[number];

/**
 * Allowed next states. A cycle that never started cannot be completed, only aborted. Finished
 * cycles are read-only evidence: to change a result, reopen the cycle first (this is audited).
 */
export const CYCLE_TRANSITIONS: Readonly<Record<CycleStatus, readonly CycleStatus[]>> = {
  PLANNED: ['IN_PROGRESS', 'ABORTED'],
  IN_PROGRESS: ['COMPLETED', 'ABORTED'],
  COMPLETED: ['IN_PROGRESS'],
  ABORTED: ['IN_PROGRESS'],
};

const isStatus = (value: string): value is CycleStatus => Object.hasOwn(CYCLE_TRANSITIONS, value);

export const allowedTransitions = (from: string): readonly CycleStatus[] => (isStatus(from) ? CYCLE_TRANSITIONS[from] : []);

/** Keeping the current status is always allowed: edit forms send every field. */
export const canTransition = (from: string, to: CycleStatus): boolean => from === to || allowedTransitions(from).includes(to);

/** Results can be recorded, and test cases added or removed, only while the cycle is open. */
export const isOpen = (status: string): boolean => status === 'PLANNED' || status === 'IN_PROGRESS';

/** Recording the first real result starts a planned cycle; resetting a result to PENDING does not. */
export const startsCycle = (cycleStatus: string, result: string): boolean => cycleStatus === 'PLANNED' && result !== 'PENDING';
