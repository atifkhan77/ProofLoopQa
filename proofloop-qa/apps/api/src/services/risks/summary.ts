import { calculateRiskLevel, currentScoreOf, RISK_LEVELS, RISK_STATUSES, type RiskLevel, type ScoredRisk } from './scoring';

const SCALE = [1, 2, 3, 4, 5] as const;

/** Attention lists show the highest scores first and are cut here; `total` holds the full count. */
export const ATTENTION_LIMIT = 50;

export interface LinkedTestCase {
  id: string;
  tcId: string;
  title: string;
  /** Latest PASSED or FAILED result, or null when the test case has none. */
  lastResult: string | null;
}

export interface AnalysedRequirement {
  id: string;
  reqId: string;
  title: string;
  businessCriticality: string;
  module: { id: string; name: string };
  testCases: LinkedTestCase[];
}

export interface AnalysedRisk extends ScoredRisk {
  id: string;
  title: string;
  probability: number;
  impact: number;
  level: string;
  requirement: AnalysedRequirement;
}

const isActive = (risk: ScoredRisk) => risk.status !== 'CLOSED';
const failedCases = (requirement: AnalysedRequirement) =>
  requirement.testCases.filter((testCase) => testCase.lastResult === 'FAILED');
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function countBy<K extends string>(keys: readonly K[], values: string[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, values.filter((value) => value === key).length])) as Record<K, number>;
}

function buildHeatMap(risks: AnalysedRisk[]) {
  return SCALE.flatMap((probability) =>
    SCALE.map((impact) => ({
      probability,
      impact,
      level: calculateRiskLevel(probability * impact),
      count: risks.filter((risk) => risk.probability === probability && risk.impact === impact).length,
    })),
  );
}

function attentionList(risks: AnalysedRisk[]) {
  const items = [...risks]
    .sort((a, b) => currentScoreOf(b) - currentScoreOf(a) || a.title.localeCompare(b.title))
    .slice(0, ATTENTION_LIMIT)
    .map((risk) => ({
      id: risk.id,
      title: risk.title,
      status: risk.status,
      currentScore: currentScoreOf(risk),
      currentLevel: calculateRiskLevel(currentScoreOf(risk)),
      requirement: { id: risk.requirement.id, reqId: risk.requirement.reqId, title: risk.requirement.title },
      failedTestCases: failedCases(risk.requirement).map(({ id, tcId, title }) => ({ id, tcId, title })),
    }));
  return { total: risks.length, items };
}

/** Everything except `byStatus` covers risks that are not CLOSED. */
export function buildRiskSummary(risks: AnalysedRisk[]) {
  const active = risks.filter(isActive);
  return {
    totalRisks: risks.length,
    activeRisks: active.length,
    byStatus: countBy(RISK_STATUSES, risks.map((risk) => risk.status)),
    byLevel: countBy(RISK_LEVELS, active.map((risk) => risk.level)),
    inherentTotal: sum(active.map((risk) => risk.riskScore)),
    residualTotal: sum(active.map(currentScoreOf)),
    heatMap: buildHeatMap(active),
    withoutTestCase: attentionList(active.filter((risk) => risk.requirement.testCases.length === 0)),
    withFailingTests: attentionList(active.filter((risk) => failedCases(risk.requirement).length > 0)),
  };
}

export interface RequirementExposure {
  requirementId: string;
  reqId: string;
  title: string;
  businessCriticality: string;
  module: { id: string; name: string };
  activeRisks: number;
  exposure: number;
  highestScore: number;
  highestLevel: RiskLevel;
  testCases: number;
  failingTestCases: number;
}

/**
 * exposure = sum over the requirement's risks that are not CLOSED of (current score)^2 / 25.
 *
 * Squaring keeps many minor risks from outranking one severe risk: a 5x5 risk counts 25, a risk
 * scored 5 counts 1. The current score is the residual one after mitigation (see currentScoreOf).
 */
export const calculateExposure = (currentScores: number[]): number =>
  Math.round(sum(currentScores.map((score) => (score * score) / 25)) * 100) / 100;

function toExposure(requirement: AnalysedRequirement, risks: AnalysedRisk[]): RequirementExposure {
  const scores = risks.map(currentScoreOf);
  const highestScore = Math.max(...scores);
  return {
    requirementId: requirement.id,
    reqId: requirement.reqId,
    title: requirement.title,
    businessCriticality: requirement.businessCriticality,
    module: requirement.module,
    activeRisks: risks.length,
    exposure: calculateExposure(scores),
    highestScore,
    highestLevel: calculateRiskLevel(highestScore),
    testCases: requirement.testCases.length,
    failingTestCases: failedCases(requirement).length,
  };
}

/** Requirements with at least one active risk, highest exposure first; ties: failing tests, then untested, then ID. */
export function rankRequirementExposure(risks: AnalysedRisk[]): RequirementExposure[] {
  const byRequirement = new Map<string, AnalysedRisk[]>();
  for (const risk of risks.filter(isActive)) {
    byRequirement.set(risk.requirement.id, [...(byRequirement.get(risk.requirement.id) ?? []), risk]);
  }
  return [...byRequirement.values()]
    .map((group) => toExposure(group[0].requirement, group))
    .sort(
      (a, b) =>
        b.exposure - a.exposure ||
        b.failingTestCases - a.failingTestCases ||
        Number(b.testCases === 0) - Number(a.testCases === 0) ||
        a.reqId.localeCompare(b.reqId, 'en', { numeric: true }),
    );
}
