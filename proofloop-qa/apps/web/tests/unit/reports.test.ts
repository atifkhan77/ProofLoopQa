import { describe, expect, it } from 'vitest';
import { addDays, effectiveRange, matchingPreset, presetRange, timeZoneOptions, todayIn } from '@/components/reports/report-dates';
import { filterRequirements, formatChange, formatRate, hasResults, requirementState } from '@/components/reports/report-format';
import type { RequirementReportItem, SourceTotals } from '@/lib/api/reports';

const NOW = new Date('2026-03-15T20:30:00Z');
const row = (overrides: Partial<RequirementReportItem>): RequirementReportItem => ({
  id: 'r', reqId: 'REQ-1', title: 'Login', priority: 'HIGH', moduleName: 'Accounts', testCaseCount: 1, executedCaseCount: 0, passedCaseCount: 0,
  criticalBugsCount: 0, isCovered: true, isExecuted: false, isPassing: false, ...overrides,
});

describe('report dates', () => {
  it.each([['UTC', '2026-03-15'], ['Asia/Karachi', '2026-03-16']])('todayIn_%s_is%s', (zone, expected) => {
    expect(todayIn(zone, NOW)).toBe(expected);
  });

  it('todayIn_unknownZoneFromUrl_doesNotThrow', () => expect(todayIn('Mars/Base', NOW)).toMatch(/^2026-03-1[56]$/));

  it('effectiveRange_noDates_isLast30Days', () => {
    expect(effectiveRange({}, '2026-03-15')).toEqual({ from: '2026-02-14', to: '2026-03-15' });
  });

  it('effectiveRange_invalidEndDate_doesNotThrow', () => expect(effectiveRange({ to: 'x' }, '2026-03-15').from).toBe(''));

  it('matchingPreset_presetRange_isRecognised', () => {
    expect(matchingPreset(presetRange(7, '2026-03-15'), '2026-03-15')).toBe(7);
    expect(matchingPreset({ from: '2026-03-01', to: '2026-03-07' }, '2026-03-15')).toBeNull();
  });

  it('addDays_acrossMonth_isCalendarCorrect', () => expect(addDays('2026-03-01', -1)).toBe('2026-02-28'));

  it('timeZoneOptions_selectedAlias_isOfferedOnce', () => {
    const options = timeZoneOptions('Asia/Calcutta');

    expect(options.filter((zone) => zone === 'Asia/Calcutta')).toHaveLength(1);
    expect(options).toContain('UTC');
  });
});

describe('report format', () => {
  it('formatRate_null_isNoDataNotZero', () => {
    expect(formatRate(null)).toBe('No data');
    expect(formatRate(0)).toBe('0%');
  });

  it.each([
    [{ change: 3, unit: 'count' }, '+3'],
    [{ change: -1, unit: 'points' }, '−1 point'],
    [{ change: 0, unit: 'points' }, 'No change'],
    [{ change: null, unit: 'count' }, 'Not comparable'],
  ] as const)('formatChange_%o_is%s', (metric, expected) => expect(formatChange(metric)).toBe(expected));

  it.each([
    ['withoutTests', row({ testCaseCount: 0 }), 'NO_TESTS'],
    ['neverRun', row({}), 'NOT_EXECUTED'],
    ['executedNotPassing', row({ isExecuted: true }), 'FAILING'],
    ['executedAndPassing', row({ isExecuted: true, isPassing: true }), 'PASSING'],
  ])('requirementState_%s', (_name, item, expected) => expect(requirementState(item)).toBe(expected));

  it('filterRequirements_blockedAndSearch_areCombined', () => {
    const rows = [row({ id: 'a', criticalBugsCount: 1 }), row({ id: 'b', criticalBugsCount: 1, title: 'Export', reqId: 'REQ-2' }), row({ id: 'c' })];

    expect(filterRequirements(rows, 'BLOCKED', ' login ').map((item) => item.id)).toEqual(['a']);
  });

  it('hasResults_onlyUnavailableOrEmptySources_isFalse', () => {
    const empty: SourceTotals = { passed: 0, failed: 0, blocked: 0, skipped: 0, total: 0, passRate: null, runs: null };

    expect(hasResults({ manual: empty, automation: null, apiCollection: null, apiAdhoc: null })).toBe(false);
    expect(hasResults({ manual: { ...empty, blocked: 1, total: 1, passRate: 0 }, automation: null, apiCollection: null, apiAdhoc: null })).toBe(true);
  });
});
