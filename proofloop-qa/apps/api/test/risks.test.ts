import { describe, expect, it } from 'vitest';
import { csvCell } from '../src/services/risks/csv';
import { calculateRiskLevel, currentScoreOf, derivedScores } from '../src/services/risks/scoring';
import {
  ATTENTION_LIMIT,
  buildRiskSummary,
  calculateExposure,
  rankRequirementExposure,
  type AnalysedRequirement,
  type AnalysedRisk,
} from '../src/services/risks/summary';
import { planRiskUpdate, type RiskChanges, type RiskState } from '../src/services/risks/workflow';
import { listRisksQuerySchema } from '../src/validations/risk.validation';

const state = (overrides: Partial<RiskState> = {}): RiskState => ({
  title: 'Gateway outage',
  description: 'd',
  probability: 4,
  impact: 5,
  mitigation: null,
  status: 'OPEN',
  residualProbability: null,
  residualImpact: null,
  ...overrides,
});
const MITIGATED = { status: 'MITIGATED', mitigation: 'Failover', residualProbability: 2, residualImpact: 5 } as const;

const requirement = (reqId: string, results: Array<string | null> = []): AnalysedRequirement => ({
  id: `id-${reqId}`,
  reqId,
  title: reqId,
  businessCriticality: 'HIGH',
  module: { id: 'm', name: 'Payments' },
  testCases: results.map((lastResult, index) => ({ id: `tc${index}`, tcId: `TC-${index}`, title: 't', lastResult })),
});

const risk = (probability: number, impact: number, overrides: Partial<AnalysedRisk> = {}): AnalysedRisk => ({
  id: `${probability}x${impact}`,
  title: `Risk ${probability}x${impact}`,
  probability,
  impact,
  riskScore: probability * impact,
  level: calculateRiskLevel(probability * impact),
  status: 'OPEN',
  residualProbability: null,
  residualImpact: null,
  requirement: requirement('REQ-1'),
  ...overrides,
});

describe('scoring', () => {
  it.each([
    [1, 'LOW'],
    [5, 'LOW'],
    [6, 'MEDIUM'],
    [10, 'MEDIUM'],
    [12, 'HIGH'],
    [16, 'HIGH'],
    [20, 'CRITICAL'],
    [25, 'CRITICAL'],
  ])('calculateRiskLevel_score%i_returns%s', (score, level) => {
    expect(calculateRiskLevel(score)).toBe(level);
  });

  it.each([
    ['openWithTarget_usesInherent', 'OPEN', 2, 20],
    ['mitigated_usesResidual', 'MITIGATED', 2, 4],
    ['acceptedWithResidual_usesResidual', 'ACCEPTED', 2, 4],
    ['acceptedWithoutResidual_usesInherent', 'ACCEPTED', null, 20],
    ['closed_isZero', 'CLOSED', 2, 0],
  ])('currentScoreOf_%s', (_name, status, residual, expected) => {
    expect(currentScoreOf({ riskScore: 20, status, residualProbability: residual, residualImpact: residual })).toBe(expected);
  });

  it('derivedScores_withoutResidual_returnsNullNotZero', () => {
    expect(derivedScores(risk(2, 3))).toEqual({ residualScore: null, residualLevel: null, currentScore: 6 });
  });
});

describe('planRiskUpdate', () => {
  it('planRiskUpdate_changedImpact_recomputesScoreAndLevel', () => {
    const plan = planRiskUpdate(state(), { impact: 1 }, 'QA_ENGINEER');

    expect(plan).toMatchObject({ ok: true, data: { probability: 4, impact: 1, riskScore: 4, level: 'LOW' } });
  });

  it('planRiskUpdate_completeMitigation_isAllowedForEngineer', () => {
    expect(planRiskUpdate(state(), MITIGATED, 'QA_ENGINEER').ok).toBe(true);
  });

  const rejected: Array<[string, RiskState, RiskChanges, string]> = [
    ['mitigatedWithoutText', state(), { ...MITIGATED, mitigation: '  ' }, 'mitigation'],
    ['mitigatedWithoutResidual', state({ mitigation: 'x' }), { status: 'MITIGATED' }, 'residualProbability'],
    ['clearingMitigationOfMitigatedRisk', state(MITIGATED), { mitigation: null }, 'mitigation'],
    ['onlyOneResidualValue', state(), { residualProbability: 2 }, 'residualImpact'],
    ['residualAboveInherent', state(), { residualProbability: 5, residualImpact: 5 }, 'residualProbability'],
    ['inherentLoweredBelowResidual', state(MITIGATED), { impact: 1 }, 'residualProbability'],
    ['closedToMitigated', state({ status: 'CLOSED' }), MITIGATED, 'status'],
  ];
  it.each(rejected)('planRiskUpdate_%s_isRejected', (_name, before, changes, field) => {
    expect(planRiskUpdate(before, changes, 'ADMIN')).toMatchObject({ ok: false, violation: { status: 400, field } });
  });

  it('planRiskUpdate_residualEqualToInherent_isAllowed', () => {
    expect(planRiskUpdate(state(), { residualProbability: 5, residualImpact: 4 }, 'ADMIN').ok).toBe(true);
  });

  it.each([
    ['ADMIN', true],
    ['QA_LEAD', true],
    ['QA_ENGINEER', false],
  ] as const)('planRiskUpdate_acceptAs%s_allowed%s', (role, ok) => {
    expect(planRiskUpdate(state(), { status: 'ACCEPTED' }, role).ok).toBe(ok);
  });

  it('planRiskUpdate_engineerRescoresAcceptedRisk_isForbiddenButTextEditIsAllowed', () => {
    const accepted = state({ status: 'ACCEPTED' });

    expect(planRiskUpdate(accepted, { probability: 1 }, 'QA_ENGINEER')).toMatchObject({ ok: false, violation: { status: 403 } });
    expect(planRiskUpdate(accepted, { title: 'Renamed' }, 'QA_ENGINEER').ok).toBe(true);
    expect(planRiskUpdate(accepted, { status: 'OPEN' }, 'QA_ENGINEER').ok).toBe(true);
  });
});

describe('buildRiskSummary', () => {
  it('buildRiskSummary_noRisks_returnsZeroCountsAndFullGrid', () => {
    const summary = buildRiskSummary([]);

    expect(summary).toMatchObject({ totalRisks: 0, activeRisks: 0, inherentTotal: 0, residualTotal: 0 });
    expect(summary.heatMap).toHaveLength(25);
  });

  it('buildRiskSummary_closedRisk_countsOnlyInStatus', () => {
    const risks = [
      risk(5, 5),
      risk(5, 5, { status: 'MITIGATED', residualProbability: 1, residualImpact: 5 }),
      risk(5, 5, { status: 'CLOSED' }),
    ];

    const summary = buildRiskSummary(risks);

    expect(summary.byStatus).toEqual({ OPEN: 1, MITIGATED: 1, ACCEPTED: 0, CLOSED: 1 });
    expect(summary.byLevel.CRITICAL).toBe(2);
    expect(summary.heatMap.find((cell) => cell.probability === 5 && cell.impact === 5)?.count).toBe(2);
    expect([summary.inherentTotal, summary.residualTotal]).toEqual([50, 30]);
  });

  it('buildRiskSummary_attentionLists_separateUntestedFromFailing', () => {
    const risks = [
      risk(1, 1, { id: 'untested' }),
      risk(1, 2, { id: 'failing', requirement: requirement('REQ-2', ['PASSED', 'FAILED']) }),
      risk(1, 3, { id: 'notRun', requirement: requirement('REQ-3', [null]) }),
    ];

    const summary = buildRiskSummary(risks);

    expect(summary.withoutTestCase.items.map((item) => item.id)).toEqual(['untested']);
    expect(summary.withFailingTests.items.map((item) => item.id)).toEqual(['failing']);
    expect(summary.withFailingTests.items[0].failedTestCases.map((testCase) => testCase.tcId)).toEqual(['TC-1']);
  });

  it('buildRiskSummary_moreThanLimit_cutsItemsButReportsTotal', () => {
    const summary = buildRiskSummary(Array.from({ length: ATTENTION_LIMIT + 1 }, () => risk(1, 1)));

    expect(summary.withoutTestCase.total).toBe(ATTENTION_LIMIT + 1);
    expect(summary.withoutTestCase.items).toHaveLength(ATTENTION_LIMIT);
  });
});

describe('requirement exposure', () => {
  it('calculateExposure_oneSevereRisk_outweighsManyMinorOnes', () => {
    expect(calculateExposure([25])).toBe(25);
    expect(calculateExposure([5, 5, 5, 5, 5])).toBe(5);
  });

  it('rankRequirementExposure_mixedRisks_ranksByExposureThenFailingThenUntested', () => {
    const tested = requirement('REQ-1', ['PASSED']);
    const untested = requirement('REQ-10');
    const failing = requirement('REQ-9', ['FAILED']);
    const severe = requirement('REQ-3', ['PASSED']);
    const closed = requirement('REQ-4');
    const risks = [
      risk(2, 5, { requirement: tested }),
      risk(2, 5, { requirement: untested }),
      risk(2, 5, { requirement: failing }),
      risk(4, 5, { requirement: severe }),
      risk(5, 5, { requirement: closed, status: 'CLOSED' }),
    ];

    const ranking = rankRequirementExposure(risks);

    expect(ranking.map((row) => row.reqId)).toEqual(['REQ-3', 'REQ-9', 'REQ-10', 'REQ-1']);
    expect(ranking[0]).toMatchObject({ exposure: 16, activeRisks: 1, highestScore: 20, highestLevel: 'CRITICAL' });
  });
});

describe('csvCell', () => {
  it.each([
    ['formula', '=HYPERLINK("http://x")', `"'=HYPERLINK(""http://x"")"`],
    ['plus', '+1', "'+1"],
    ['minus', '-1', "'-1"],
    ['at', '@SUM(A1)', "'@SUM(A1)"],
    ['leadingSpaceBeforeFormula', ' =1', "' =1"],
    ['tab', '\t=1', "'\t=1"],
    ['commaAndQuote', 'a, "b"', '"a, ""b"""'],
    ['newline', 'a\nb', '"a\nb"'],
    ['plainText', 'Slow refunds', 'Slow refunds'],
    ['number', 12, '12'],
    ['missing', null, ''],
  ])('csvCell_%s_isEscaped', (_name, value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });
});

describe('listRisksQuerySchema', () => {
  it('listRisksQuerySchema_noParameters_keepsDefaultOrderAndNoPaging', () => {
    expect(listRisksQuerySchema.parse({})).toEqual({ sort: 'score', order: 'desc', offset: 0 });
  });

  it('listRisksQuerySchema_commaSeparatedStatus_returnsList', () => {
    expect(listRisksQuerySchema.parse({ status: 'OPEN,MITIGATED' }).status).toEqual(['OPEN', 'MITIGATED']);
  });

  it.each([{ status: 'DONE' }, { level: '' }, { probability: '6' }, { sort: 'riskScore' }, { limit: '201' }])(
    'listRisksQuerySchema_invalid%o_isRejected',
    (query) => {
      expect(listRisksQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});
