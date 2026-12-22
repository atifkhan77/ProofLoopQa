import type { Role } from '@proofloop/prisma';
import { calculateRiskLevel, residualScoreOf, type RiskStatus } from './scoring';

export const RISK_TRANSITIONS: Readonly<Record<RiskStatus, readonly RiskStatus[]>> = {
  OPEN: ['MITIGATED', 'ACCEPTED', 'CLOSED'],
  MITIGATED: ['OPEN', 'ACCEPTED', 'CLOSED'],
  ACCEPTED: ['OPEN', 'MITIGATED', 'CLOSED'],
  CLOSED: ['OPEN'],
};

const ACCEPTING_ROLES: readonly Role[] = ['ADMIN', 'QA_LEAD'];
const SCALE_FIELDS = ['probability', 'impact', 'residualProbability', 'residualImpact'] as const;

export interface RiskState {
  title: string;
  description: string;
  probability: number;
  impact: number;
  mitigation: string | null;
  status: string;
  residualProbability: number | null;
  residualImpact: number | null;
}

export type RiskChanges = Partial<Omit<RiskState, 'status'>> & { status?: RiskStatus };

export interface RuleViolation {
  status: 400 | 403;
  field: keyof RiskState;
  message: string;
}

export type RiskPlan =
  | { ok: true; data: RiskState & { riskScore: number; level: string } }
  | { ok: false; violation: RuleViolation };

const violation = (field: keyof RiskState, message: string, status: 400 | 403 = 400): RuleViolation => ({
  status,
  field,
  message,
});

function checkTransition(from: string, to: string): RuleViolation | null {
  if (from === to) return null;
  const allowed = RISK_TRANSITIONS[from as RiskStatus] ?? [];
  return allowed.includes(to as RiskStatus) ? null : violation('status', `A risk cannot move from ${from} to ${to}`);
}

/** Accepting a risk, or changing the scores somebody accepted, is a lead's decision. */
function checkAcceptance(before: RiskState, after: RiskState, role: Role): RuleViolation | null {
  if (after.status !== 'ACCEPTED' || ACCEPTING_ROLES.includes(role)) return null;
  if (before.status !== 'ACCEPTED') return violation('status', 'Only an ADMIN or QA_LEAD can accept a risk', 403);
  const isRescored = SCALE_FIELDS.some((field) => before[field] !== after[field]);
  return isRescored
    ? violation('status', 'Only an ADMIN or QA_LEAD can re-score an accepted risk. Reopen it first.', 403)
    : null;
}

function checkResidual(after: RiskState): RuleViolation | null {
  if ((after.residualProbability === null) !== (after.residualImpact === null)) {
    const missing = after.residualProbability === null ? 'residualProbability' : 'residualImpact';
    return violation(missing, 'Set residual probability and residual impact together');
  }
  const residual = residualScoreOf(after);
  const inherent = after.probability * after.impact;
  return residual !== null && residual > inherent
    ? violation('residualProbability', `Residual score (${residual}) cannot exceed the inherent score (${inherent})`)
    : null;
}

function checkMitigation(after: RiskState): RuleViolation | null {
  if (after.status !== 'MITIGATED') return null;
  if (!after.mitigation?.trim()) return violation('mitigation', 'A mitigated risk needs a mitigation description');
  return residualScoreOf(after) === null
    ? violation('residualProbability', 'A mitigated risk needs a residual probability and impact')
    : null;
}

/** Applies `changes` to a risk and checks every rule on the result, not only on the changed fields. */
export function planRiskUpdate(before: RiskState, changes: RiskChanges, role: Role): RiskPlan {
  const after: RiskState = {
    title: changes.title ?? before.title,
    description: changes.description ?? before.description,
    probability: changes.probability ?? before.probability,
    impact: changes.impact ?? before.impact,
    status: changes.status ?? before.status,
    // null clears these, undefined leaves them unchanged.
    mitigation: changes.mitigation === undefined ? before.mitigation : changes.mitigation || null,
    residualProbability:
      changes.residualProbability === undefined ? before.residualProbability : changes.residualProbability,
    residualImpact: changes.residualImpact === undefined ? before.residualImpact : changes.residualImpact,
  };

  const broken =
    checkTransition(before.status, after.status) ??
    checkAcceptance(before, after, role) ??
    checkResidual(after) ??
    checkMitigation(after);
  if (broken) return { ok: false, violation: broken };

  const riskScore = after.probability * after.impact;
  return { ok: true, data: { ...after, riskScore, level: calculateRiskLevel(riskScore) } };
}
