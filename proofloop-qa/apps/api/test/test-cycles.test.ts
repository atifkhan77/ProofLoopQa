import { describe, expect, it } from 'vitest';
import { countStatuses, cycleStats } from '../src/services/test-cycles/stats';
import { allowedTransitions, canTransition, isOpen, startsCycle, TEST_CYCLE_STATUSES, type CycleStatus } from '../src/services/test-cycles/workflow';
import { bulkRecordSchema, createTestCycleSchema, recordExecutionSchema } from '../src/validations/test-cycle.validation';

describe('workflow', () => {
  const allowed: Array<[CycleStatus, CycleStatus]> = [
    ['PLANNED', 'IN_PROGRESS'],
    ['PLANNED', 'ABORTED'],
    ['IN_PROGRESS', 'COMPLETED'],
    ['IN_PROGRESS', 'ABORTED'],
    ['COMPLETED', 'IN_PROGRESS'],
    ['ABORTED', 'IN_PROGRESS'],
  ];

  it('canTransition_everyPair_matchesTheTable', () => {
    const pairs = TEST_CYCLE_STATUSES.flatMap((from) => TEST_CYCLE_STATUSES.map((to) => [from, to] as [CycleStatus, CycleStatus]));

    const actual = pairs.filter(([from, to]) => from !== to && canTransition(from, to));

    expect(actual).toEqual(expect.arrayContaining(allowed));
    expect(actual).toHaveLength(allowed.length);
    expect(pairs.filter(([from, to]) => from === to).every(([from, to]) => canTransition(from, to))).toBe(true);
  });

  it('allowedTransitions_unknownStoredStatus_isEmpty', () => {
    expect(allowedTransitions('toString')).toEqual([]);
  });

  it('isOpen_finishedCycles_areClosed', () => {
    expect(TEST_CYCLE_STATUSES.filter(isOpen)).toEqual(['PLANNED', 'IN_PROGRESS']);
  });

  it.each([
    ['PLANNED', 'PASSED', true],
    ['PLANNED', 'PENDING', false],
    ['IN_PROGRESS', 'PASSED', false],
  ])('startsCycle_%sWith%s_is%s', (status, result, expected) => {
    expect(startsCycle(status, result)).toBe(expected);
  });
});

describe('cycleStats', () => {
  it('cycleStats_mixedResults_countsAndRates', () => {
    const rows = ['PASSED', 'PASSED', 'FAILED', 'BLOCKED', 'PENDING'].map((status) => ({ status }));

    expect(cycleStats(countStatuses(rows))).toEqual({
      totalCount: 5, passedCount: 2, failedCount: 1, skippedCount: 0, pendingCount: 1, blockedCount: 1,
      executedCount: 4, passRate: 40, progress: 80, executedPassRate: 66,
    });
  });

  it('cycleStats_nothingExecuted_hasNoExecutedPassRate', () => {
    expect(cycleStats({ PENDING: 3 })).toMatchObject({ progress: 0, executedPassRate: null });
    expect(cycleStats({})).toMatchObject({ totalCount: 0, passRate: 0, executedPassRate: null });
  });
});

describe('validation', () => {
  it('createTestCycleSchema_repeatedTestCase_isCountedOnce', () => {
    expect(createTestCycleSchema.parse({ name: 'n', testCaseIds: ['a', 'b', 'a'] }).testCaseIds).toEqual(['a', 'b']);
  });

  it('recordExecutionSchema_withoutVersion_staysValidForExistingClients', () => {
    expect(recordExecutionSchema.parse({ status: 'PASSED' })).toEqual({ status: 'PASSED' });
    expect(recordExecutionSchema.safeParse({ status: 'PASSED', updatedAt: 'yesterday' }).success).toBe(false);
  });

  it('bulkRecordSchema_sameExecutionTwice_isRejected', () => {
    expect(bulkRecordSchema.safeParse({ status: 'PASSED', executions: [{ id: 'a' }, { id: 'a' }] }).success).toBe(false);
  });
});
