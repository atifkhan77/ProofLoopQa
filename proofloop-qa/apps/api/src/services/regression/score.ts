/**
 * Risk-based test selection score.
 *
 * score = sum of the components below. Each component is weight x factor, factor in 0..1, and is
 * returned with its reason, so the total can always be explained. Inputs that are missing score 0
 * and say so; a test case without results is flagged `neverRun` and is never treated as passing.
 *
 *   component         weight  factor
 *   changeImpact        40    1 requirement changed, 0.75 only its module changed (only with a change set)
 *   requirementRisk     35    highest current score of the requirement's risks / 25
 *                             (status and residual aware: services/risks/scoring.currentScoreOf)
 *   failureHistory      25    1 - 0.5^F, F = sum over failures of 0.5^(age in days / 30)
 *   openDefects         20    sum over open defects of CRITICAL 1, HIGH 0.6, MEDIUM 0.3, LOW 0.1, capped at 1
 *   staleness           10    days since the last PASSED/FAILED result / 90, capped at 1; never run = 1
 *   priority            10    HIGH 1, MEDIUM 0.5, LOW 0
 *
 * The maximum is 100, or 140 with a change set. The weights are a documented judgement, not a
 * trained model: risk outweighs history, history outweighs age.
 */
export const WEIGHTS = {
  changeImpact: 40,
  requirementRisk: 35,
  failureHistory: 25,
  openDefects: 20,
  staleness: 10,
  priority: 10,
} as const;

export type ScoreFactor = keyof typeof WEIGHTS;

export const FAILURE_HALF_LIFE_DAYS = 30;
export const STALE_AFTER_DAYS = 90;
const DAY_MS = 86_400_000;
const MAX_RISK_SCORE = 25;
const SEVERITY_FACTOR: Readonly<Record<string, number>> = { CRITICAL: 1, HIGH: 0.6, MEDIUM: 0.3, LOW: 0.1 };
const PRIORITY_FACTOR: Readonly<Record<string, number>> = { HIGH: 1, MEDIUM: 0.5, LOW: 0 };

export interface TestResultPoint {
  status: 'PASSED' | 'FAILED';
  at: Date;
}

export interface ScorableTestCase {
  id: string;
  tcId: string;
  title: string;
  priority: string;
  requirement: { id: string; reqId: string; title: string; moduleId: string; moduleName: string } | null;
  /** Current scores (0..25) of the requirement's risks; closed risks are 0. */
  riskScores: readonly number[];
  /** PASSED and FAILED results, in any order. */
  results: readonly TestResultPoint[];
  /** Severities of its defects that are not closed. */
  openDefects: readonly string[];
}

export interface ChangeSet {
  moduleIds: ReadonlySet<string>;
  requirementIds: ReadonlySet<string>;
}

export interface Contribution {
  factor: ScoreFactor;
  points: number;
  max: number;
  reason: string;
}

export interface ScoredTestCase {
  id: string;
  tcId: string;
  title: string;
  priority: string;
  requirement: ScorableTestCase['requirement'];
  score: number;
  neverRun: boolean;
  lastResult: { status: 'PASSED' | 'FAILED'; at: Date } | null;
  /** Highest current risk score of the requirement, 0 without an active risk. */
  riskScore: number;
  contributions: Contribution[];
}

const round = (value: number) => Math.round(value * 10) / 10;
const ageInDays = (at: Date, now: Date) => Math.max(0, (now.getTime() - at.getTime()) / DAY_MS);
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const contribution = (factor: ScoreFactor, share: number, reason: string): Contribution => ({
  factor,
  points: round(WEIGHTS[factor] * Math.min(1, share)),
  max: WEIGHTS[factor],
  reason,
});

function changeImpact({ requirement }: ScorableTestCase, changes: ChangeSet): Contribution {
  if (requirement && changes.requirementIds.has(requirement.id)) {
    return contribution('changeImpact', 1, `${requirement.reqId} is marked as changed`);
  }
  if (requirement && changes.moduleIds.has(requirement.moduleId)) {
    return contribution('changeImpact', 0.75, `Module ${requirement.moduleName} is marked as changed`);
  }
  return contribution('changeImpact', 0, requirement ? 'Outside the changed area' : 'No requirement, so change impact is unknown');
}

function requirementRisk({ requirement, riskScores }: ScorableTestCase, highest: number): Contribution {
  if (!requirement) return contribution('requirementRisk', 0, 'No linked requirement, so its risk is unknown');
  if (riskScores.length === 0) return contribution('requirementRisk', 0, `${requirement.reqId} has no recorded risks`);
  if (highest === 0) return contribution('requirementRisk', 0, `All risks of ${requirement.reqId} are closed`);
  return contribution('requirementRisk', highest / MAX_RISK_SCORE, `Highest current risk of ${requirement.reqId}: ${highest} of 25`);
}

/** Exponential decay: a failure counts half after every FAILURE_HALF_LIFE_DAYS. */
export const decayedFailures = (results: readonly TestResultPoint[], now: Date): number =>
  results
    .filter(({ status }) => status === 'FAILED')
    .reduce((sum, { at }) => sum + 0.5 ** (ageInDays(at, now) / FAILURE_HALF_LIFE_DAYS), 0);

function failureHistory(results: readonly TestResultPoint[], now: Date): Contribution {
  if (results.length === 0) return contribution('failureHistory', 0, 'No results yet, so its reliability is unknown');
  const failures = results.filter(({ status }) => status === 'FAILED').length;
  return contribution(
    'failureHistory',
    1 - 0.5 ** decayedFailures(results, now),
    failures === 0 ? `No failure in ${plural(results.length, 'result')}` : `Failed ${failures} of ${plural(results.length, 'result')}, recent failures count more`,
  );
}

function openDefects(severities: readonly string[]): Contribution {
  const share = severities.reduce((sum, severity) => sum + (SEVERITY_FACTOR[severity] ?? 0), 0);
  const counts = Object.keys(SEVERITY_FACTOR)
    .map((severity) => ({ severity, count: severities.filter((item) => item === severity).length }))
    .filter(({ count }) => count > 0)
    .map(({ severity, count }) => `${count} ${severity.toLowerCase()}`);
  return contribution('openDefects', share, counts.length === 0 ? 'No open defects' : `Open defects: ${counts.join(', ')}`);
}

function staleness(last: TestResultPoint | null, now: Date): Contribution {
  if (!last) return contribution('staleness', 1, 'Never executed');
  const days = ageInDays(last.at, now);
  const whole = Math.floor(days);
  return contribution('staleness', days / STALE_AFTER_DAYS, whole === 0 ? 'Last run today' : `Last run ${plural(whole, 'day')} ago`);
}

const priorityOf = (priority: string) => contribution('priority', PRIORITY_FACTOR[priority] ?? 0, `${priority} priority`);

export const latestResult = (results: readonly TestResultPoint[]): TestResultPoint | null =>
  results.reduce<TestResultPoint | null>((latest, result) => (!latest || result.at > latest.at ? result : latest), null);

export function scoreTestCase(testCase: ScorableTestCase, now: Date, changes: ChangeSet | null): ScoredTestCase {
  const riskScore = Math.max(0, ...testCase.riskScores);
  const last = latestResult(testCase.results);
  const contributions = [
    ...(changes ? [changeImpact(testCase, changes)] : []),
    requirementRisk(testCase, riskScore),
    failureHistory(testCase.results, now),
    openDefects(testCase.openDefects),
    staleness(last, now),
    priorityOf(testCase.priority),
  ];
  const { id, tcId, title, priority, requirement } = testCase;
  return {
    id,
    tcId,
    title,
    priority,
    requirement,
    // Sum of the rounded points, so the parts shown to the user always add up to the total.
    score: round(contributions.reduce((sum, { points }) => sum + points, 0)),
    neverRun: last === null,
    lastResult: last && { status: last.status, at: last.at },
    riskScore,
    contributions,
  };
}

const naturally = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Total order, so equal input always gives equal output: score, risk, never run first, test case ID, ID. */
export const byRank = (a: ScoredTestCase, b: ScoredTestCase): number =>
  b.score - a.score ||
  b.riskScore - a.riskScore ||
  Number(b.neverRun) - Number(a.neverRun) ||
  naturally(a.tcId, b.tcId) ||
  (a.id < b.id ? -1 : 1);

export const rankTestCases = (testCases: readonly ScorableTestCase[], now: Date, changes: ChangeSet | null): ScoredTestCase[] =>
  testCases.map((testCase) => scoreTestCase(testCase, now, changes)).sort(byRank);

export const maxScore = (hasChanges: boolean): number =>
  Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0) - (hasChanges ? 0 : WEIGHTS.changeImpact);
