import { describe, expect, it } from 'vitest';
import { decideRecovery, RECOVERY_GRACE_MS, type RunSnapshot } from '../src/recovery';

const snapshot = (overrides: Partial<RunSnapshot>): RunSnapshot => ({
  status: 'PENDING',
  idleMs: RECOVERY_GRACE_MS,
  jobState: 'unknown',
  isActiveHere: false,
  ...overrides,
});

describe('decideRecovery', () => {
  it.each([
    ['pendingWithoutJob_isRequeued', {}, 'requeue'],
    ['pendingWithFinishedJob_isRequeued', { jobState: 'completed' }, 'requeue'],
    ['pendingWithFailedJob_isRequeued', { jobState: 'failed' }, 'requeue'],
    ['pendingJustCreated_isLeftAlone', { idleMs: RECOVERY_GRACE_MS - 1 }, 'none'],
    ['runningWithoutJob_isFailed', { status: 'RUNNING' }, 'fail'],
    ['runningWithFailedJob_isFailed', { status: 'RUNNING', jobState: 'failed' }, 'fail'],
    ['runningJustChanged_isLeftAlone', { status: 'RUNNING', idleMs: 0 }, 'none'],
    ['runningHereAfterRedisLostItsData_isLeftAlone', { status: 'RUNNING', isActiveHere: true }, 'none'],
    ['cancelledWithoutJob_isLeftAlone', { status: 'CANCELLED' }, 'none'],
    ['passedWithoutJob_isLeftAlone', { status: 'PASSED' }, 'none'],
  ] as const)('decideRecovery_%s', (_name, overrides, expected) => {
    expect(decideRecovery(snapshot(overrides))).toBe(expected);
  });

  it.each(['active', 'waiting', 'delayed', 'prioritized', 'waiting-children'])('decideRecovery_withLiveJob_%s_doesNothing', (jobState) => {
    expect(decideRecovery(snapshot({ jobState }))).toBe('none');
    expect(decideRecovery(snapshot({ status: 'RUNNING', jobState }))).toBe('none');
  });
});
