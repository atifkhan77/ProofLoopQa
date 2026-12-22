import { describe, expect, it } from 'vitest';
import { buildProjectSummaries, buildTotals, type DashboardRows } from '../src/services/dashboard/summary';
import { percent } from '../src/utils/percent';

const createdAt = new Date('2026-12-01T00:00:00Z');
const project = (id: string) => ({ id, name: id, description: null, createdAt });
const rows = (overrides: Partial<DashboardRows> = {}): DashboardRows => ({
  projects: [project('a'), project('b')], defects: [], requirements: [], results: [], activeCycles: [], lastRuns: [], ...overrides,
});

describe('percent', () => {
  it.each([
    ['nothingToMeasure_isNull', 0, 0, null],
    ['almostAll_isNotRoundedUpTo100', 199, 200, 99],
    ['all_is100', 3, 3, 100],
    ['none_isZero', 0, 3, 0],
  ])('percent_%s', (_name, part, total, expected) => {
    expect(percent(part, total)).toBe(expected);
  });
});

describe('buildProjectSummaries', () => {
  it('project_withoutData_reportsNullRatesNotZero', () => {
    const [summary] = buildProjectSummaries(rows());
    expect(summary).toMatchObject({
      id: 'a', openDefects: { critical: 0, high: 0 }, coverage: { percent: null }, passRate: { percent: null }, activeCycles: 0, lastRun: null,
    });
  });

  it('rows_ofSeveralProjects_areNotMixed', () => {
    const [a, b] = buildProjectSummaries(
      rows({
        defects: [{ projectId: 'b', severity: 'CRITICAL', count: 2 }, { projectId: 'a', severity: 'HIGH', count: 1 }],
        requirements: [{ projectId: 'a', total: 4, covered: 1 }],
        results: [{ projectId: 'b', executed: 2, passed: 1 }],
        activeCycles: [{ projectId: 'b', count: 3 }],
        lastRuns: [{ projectId: 'a', id: 'x', runId: 'RUN-007', status: 'FAILED', createdAt, automationProject: 'Smoke' }],
      }),
    );
    expect(a).toMatchObject({ openDefects: { critical: 0, high: 1 }, coverage: { percent: 25 }, activeCycles: 0, lastRun: { runId: 'RUN-007', automationProject: 'Smoke' } });
    expect(b).toMatchObject({ openDefects: { critical: 2, high: 0 }, passRate: { percent: 50 }, activeCycles: 3, lastRun: null });
  });
});

describe('buildTotals', () => {
  it('rates_areWeightedByCounts_notAveragedPerProject', () => {
    const projects = buildProjectSummaries(rows({ results: [{ projectId: 'a', executed: 1, passed: 1 }, { projectId: 'b', executed: 99, passed: 0 }] }));
    expect(buildTotals(projects).passRate).toEqual({ percent: 1, part: 1, total: 100 });
  });

  it('noProjects_hasNullRates', () => {
    expect(buildTotals([])).toMatchObject({ projects: 0, coverage: { percent: null }, passRate: { percent: null } });
  });
});
