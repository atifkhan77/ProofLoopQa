import { describe, expect, it } from 'vitest';
import { coveragePercent } from '../src/services/requirements/traceability.service';
import { cycleStats } from '../src/services/test-cycles/stats';
import { percent } from '../src/utils/percent';

describe('percent', () => {
  it('percent_everyWholeShareOf100_isExact', () => {
    const shares = Array.from({ length: 101 }, (_, part) => part);
    expect(shares.map((part) => percent(part, 100))).toEqual(shares);
  });

  it.each([
    ['nothingToMeasure_isNull', 0, 0, null],
    ['almostAll_isNot100', 999, 1000, 99],
    ['all_is100', 3, 3, 100],
  ])('percent_%s', (_name, part, total, expected) => {
    expect(percent(part, total)).toBe(expected);
  });

  it('coveragePercent_29Of100_is29', () => {
    expect(coveragePercent(100, 71)).toBe(29);
  });

  it('cycleStats_oneOf200NotPassed_doesNotReach100', () => {
    expect(cycleStats({ PASSED: 199, FAILED: 1 })).toMatchObject({ passRate: 99, executedPassRate: 99 });
  });
});
