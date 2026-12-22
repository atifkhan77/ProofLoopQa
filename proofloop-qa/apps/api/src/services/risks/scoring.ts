export const RISK_LEVELS = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const RISK_STATUSES = ['OPEN', 'MITIGATED', 'ACCEPTED', 'CLOSED'] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

/** The columns that determine a risk's score. */
export interface ScoredRisk {
  riskScore: number;
  status: string;
  residualProbability: number | null;
  residualImpact: number | null;
}

/** 5x5 matrix banding of score = probability * impact (1..25). */
export const calculateRiskLevel = (score: number): RiskLevel => {
  if (score >= 20) return 'CRITICAL';
  if (score >= 12) return 'HIGH';
  if (score >= 6) return 'MEDIUM';
  return 'LOW';
};

/** Residual probability x impact, or null while the risk has no residual assessment. */
export const residualScoreOf = (risk: Pick<ScoredRisk, 'residualProbability' | 'residualImpact'>): number | null =>
  risk.residualProbability === null || risk.residualImpact === null ? null : risk.residualProbability * risk.residualImpact;

/**
 * Score that applies today. A residual assessment counts once the risk is MITIGATED or ACCEPTED;
 * on an OPEN risk it is only a target. A CLOSED risk no longer contributes.
 */
export const currentScoreOf = (risk: ScoredRisk): number => {
  if (risk.status === 'CLOSED') return 0;
  if (risk.status === 'OPEN') return risk.riskScore;
  return residualScoreOf(risk) ?? risk.riskScore;
};

/** Score fields derived on read; they are not stored. */
export const derivedScores = (risk: ScoredRisk) => {
  const residualScore = residualScoreOf(risk);
  return {
    residualScore,
    residualLevel: residualScore === null ? null : calculateRiskLevel(residualScore),
    currentScore: currentScoreOf(risk),
  };
};
