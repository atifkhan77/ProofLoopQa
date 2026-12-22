import { buildRiskSummary, rankRequirementExposure, type AnalysedRisk } from '../risks/summary';

/** The risk module's own figures, limited to one module when the report is filtered. */
export function buildRisks(allRisks: readonly AnalysedRisk[], moduleId?: string) {
  const risks = allRisks.filter((risk) => !moduleId || risk.requirement.module.id === moduleId);
  const { totalRisks, activeRisks, byLevel, byStatus, inherentTotal, residualTotal, withoutTestCase, withFailingTests } = buildRiskSummary(risks);
  const ranked = rankRequirementExposure(risks);
  return {
    totalRisks,
    activeRisks,
    byLevel,
    byStatus,
    inherentTotal,
    currentTotal: residualTotal,
    withoutTestCase: withoutTestCase.total,
    withFailingTests: withFailingTests.total,
    exposedRequirements: ranked.length,
    requirements: ranked,
  };
}

export type RiskReport = ReturnType<typeof buildRisks>;
