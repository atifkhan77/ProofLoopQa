import type { ScoredTestCase } from './score';

/** Lower bound of the HIGH band in services/risks/scoring.calculateRiskLevel. */
export const HIGH_RISK_SCORE = 12;

export interface RequirementRisk {
  id: string;
  reqId: string;
  title: string;
  /** Highest current score of its risks, 0..25. */
  riskScore: number;
}

export type SelectionReason = 'RISK_COVERAGE' | 'SCORE';
export type SelectedTestCase = ScoredTestCase & { selectedFor: SelectionReason };

export interface CoverageCount {
  total: number;
  covered: number;
  /** null when there is nothing to cover. */
  percent: number | null;
}

export interface Selection {
  selected: SelectedTestCase[];
  coverage: {
    highRisk: CoverageCount;
    requirements: CoverageCount;
    /** High-risk requirements that no test case exists for: no budget can cover them. */
    withoutTestCase: RequirementRisk[];
    /** High-risk requirements that have a test case but did not fit into the budget. */
    overBudget: RequirementRisk[];
  };
}

const coverage = (requirements: readonly RequirementRisk[], coveredIds: ReadonlySet<string>): CoverageCount => {
  const covered = requirements.filter(({ id }) => coveredIds.has(id)).length;
  // Rounded down: 100% must mean all of them.
  return { total: requirements.length, covered, percent: requirements.length === 0 ? null : Math.floor((covered / requirements.length) * 100) };
};

const byRisk = (a: RequirementRisk, b: RequirementRisk) =>
  b.riskScore - a.riskScore || a.reqId.localeCompare(b.reqId, 'en', { numeric: true }) || (a.id < b.id ? -1 : 1);

/**
 * Greedy selection of at most `budget` test cases from a ranked list.
 *
 *  1. For each high-risk requirement, highest risk first, take its best ranked test case.
 *  2. Fill the remaining budget with the best ranked test cases that are left.
 *
 * A test case belongs to at most one requirement, so step 1 covers as many high-risk requirements
 * as any selection of this size could; greedy is optimal here, not an approximation.
 */
export function selectSuite(ranked: readonly ScoredTestCase[], requirements: readonly RequirementRisk[], budget: number): Selection {
  const best = new Map<string, ScoredTestCase>();
  for (const testCase of ranked) {
    const requirementId = testCase.requirement?.id;
    if (requirementId && !best.has(requirementId)) best.set(requirementId, testCase);
  }
  const highRisk = requirements.filter(({ riskScore }) => riskScore >= HIGH_RISK_SCORE).sort(byRisk);
  const covering = highRisk.flatMap(({ id }) => best.get(id) ?? []).slice(0, budget);
  const coveringIds = new Set(covering.map(({ id }) => id));
  const filling = ranked.filter(({ id }) => !coveringIds.has(id)).slice(0, budget - covering.length);

  const selected: SelectedTestCase[] = [
    ...covering.map((testCase) => ({ ...testCase, selectedFor: 'RISK_COVERAGE' as const })),
    ...filling.map((testCase) => ({ ...testCase, selectedFor: 'SCORE' as const })),
  ];
  const coveredIds = new Set(selected.flatMap(({ requirement }) => requirement?.id ?? []));
  return {
    selected,
    coverage: {
      highRisk: coverage(highRisk, coveredIds),
      requirements: coverage(requirements, coveredIds),
      withoutTestCase: highRisk.filter(({ id }) => !best.has(id)),
      overBudget: highRisk.filter(({ id }) => best.has(id) && !coveredIds.has(id)),
    },
  };
}
