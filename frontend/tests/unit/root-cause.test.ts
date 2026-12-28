import { describe, expect, it } from 'vitest';
import { draftDefect } from '@/components/root-cause/defect-draft';
import { formatDuration, sourceLabel } from '@/components/root-cause/labels';
import type { FailureCluster } from '@/lib/api/root-cause';

const cluster = (over: Partial<FailureCluster> = {}): FailureCluster => ({
  signature: 's',
  category: 'NETWORK',
  confidence: 'HIGH',
  pattern: 'net::ERR at <origin>/login',
  excerpt: 'net::ERR at http://localhost:5173/login',
  occurrences: 3,
  runCount: 2,
  testCount: 1,
  firstSeen: '2026-01-01T00:00:00.000Z',
  lastSeen: '2026-01-02T00:00:00.000Z',
  behaviour: 'FLAKY',
  passedSince: 0,
  runs: [{ executionId: 'e', runId: 'RUN-002', automationProjectId: 'a', automationProjectName: 'Suite', createdAt: '2026-01-02T00:00:00.000Z', hasAnalysis: false }],
  tests: [{ title: 'Login works', file: 'login.spec.ts' }],
  ...over,
});

describe('draftDefect', () => {
  it('draftDefect_cluster_containsFactsAndNoSeverity', () => {
    const draft = draftDefect(cluster());

    expect(draft.title).toBe('Navigation or network: Login works');
    expect(draft.description).toContain('3 failures in 2 runs');
    expect(draft.description).toContain('net::ERR at http://localhost:5173/login');
    expect(draft.description).toContain('- Login works (login.spec.ts)');
    expect(draft.stepsToReproduce).toContain('RUN-002');
    expect(draft).not.toHaveProperty('severity');
  });

  it('draftDefect_manyTestsAndLongTitle_isShortened', () => {
    const draft = draftDefect(cluster({ testCount: 12, tests: [{ title: 'x'.repeat(400), file: null }] }));

    expect(draft.title!.length).toBeLessThanOrEqual(150);
    expect(draft.description).toContain('- and 11 more');
  });

  it('draftDefect_runFailure_usesFirstLineOfTheEvidence', () => {
    expect(draftDefect(cluster({ tests: [], testCount: 0, excerpt: 'first\nsecond' })).title).toBe('Navigation or network: first');
  });
});

describe('labels', () => {
  it.each([[null, 'unknown'], [4_400, '4s'], [125_000, '2m 5s']])('formatDuration_%s_is%s', (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });

  it('sourceLabel_namesModelOrRules', () => {
    expect(sourceLabel({ source: 'AI', model: 'm1' })).toBe('AI (m1)');
    expect(sourceLabel({ source: 'RULE_BASED', model: null })).toBe('Rule-based');
  });
});
