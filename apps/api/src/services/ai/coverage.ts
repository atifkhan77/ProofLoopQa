import { findNumericLimits, fullText, mentionsSecurity, mentionsState } from './text-analysis';
import { techniquesFromTags, type Technique } from './types';

export type CoverageGap = 'NO_TESTS' | 'HAPPY_PATH_ONLY';

export interface CoverageInput {
  id: string;
  reqId: string;
  title: string;
  description: string;
  businessCriticality: string;
  acceptanceCriteria: string[];
  testCases: { title: string; description: string | null; testType: string; tags: string[] }[];
}

export interface RequirementCoverage {
  id: string;
  reqId: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  businessCriticality: string;
  testCaseCount: number;
  /** null = at least one test goes beyond the happy path. */
  gap: CoverageGap | null;
  suggestedTechniques: Technique[];
}

const BEYOND_HAPPY_PATH: [Technique, RegExp][] = [
  ['BOUNDARY', /\b(boundar(?:y|ies)|limits?|maximum|minimum|too (?:long|short|large|small|many|few)|exceed\w*|edge)\b/i],
  ['SECURITY', /\b(unauthori[sz]ed|forbidden|injection|xss|csrf|without permissions?|access denied|401|403)\b/i],
  ['STATE', /\b(state|transition|expire[sd]?|time[sd]?\s?out|concurren\w*)\b/i],
  ['NEGATIVE', /\b(negative|invalid|in?correct|wrong|missing|empty|blank|reject\w*|refus\w*|den(?:y|ied|ies)|fail\w*|errors?|not met|cannot|duplicate|malformed)\b/i],
];

/** Techniques a test case covers: its tags, else what its type and wording show. */
export function techniquesOf(testCase: CoverageInput['testCases'][number]): Technique[] {
  const tagged = techniquesFromTags(testCase.tags);
  if (tagged.length > 0) return tagged;
  const text = `${testCase.title} ${testCase.description ?? ''}`;
  const found = BEYOND_HAPPY_PATH.filter(([, pattern]) => pattern.test(text)).map(([technique]) => technique);
  if (testCase.testType === 'SECURITY') found.push('SECURITY');
  return found.length > 0 ? [...new Set(found)] : ['EQUIVALENCE_PARTITIONING'];
}

function relevantTechniques(requirement: CoverageInput): Technique[] {
  const text = fullText(requirement);
  return [
    'EQUIVALENCE_PARTITIONING',
    ...(findNumericLimits(text).length > 0 ? (['BOUNDARY'] as const) : []),
    'NEGATIVE',
    ...(mentionsState(text) ? (['STATE'] as const) : []),
    ...(mentionsSecurity(text) ? (['SECURITY'] as const) : []),
  ];
}

export function assessRequirement(requirement: CoverageInput): RequirementCoverage {
  const covered = new Set(requirement.testCases.flatMap(techniquesOf));
  const isHappyPathOnly = [...covered].every((technique) => technique === 'EQUIVALENCE_PARTITIONING');
  const { id, reqId, title, description, acceptanceCriteria, businessCriticality, testCases } = requirement;
  return {
    id,
    reqId,
    title,
    description,
    acceptanceCriteria,
    businessCriticality,
    testCaseCount: testCases.length,
    gap: testCases.length === 0 ? 'NO_TESTS' : isHappyPathOnly ? 'HAPPY_PATH_ONLY' : null,
    suggestedTechniques: relevantTechniques(requirement).filter((technique) => !covered.has(technique)),
  };
}

const CRITICALITY = ['CRITICAL', 'HIGH', 'MODERATE', 'LOW'];
const GAP_ORDER: (CoverageGap | null)[] = ['NO_TESTS', 'HAPPY_PATH_ONLY', null];
const rank = <T>(order: readonly T[], value: T) => (order.includes(value) ? order.indexOf(value) : order.length);

/** Biggest gaps first, then by business criticality, then by ID (REQ-2 before REQ-10). */
export function compareCoverage(a: RequirementCoverage, b: RequirementCoverage): number {
  return (
    rank(GAP_ORDER, a.gap) - rank(GAP_ORDER, b.gap) ||
    rank(CRITICALITY, a.businessCriticality) - rank(CRITICALITY, b.businessCriticality) ||
    a.reqId.localeCompare(b.reqId, 'en', { numeric: true })
  );
}

export function summarizeCoverage(inputs: CoverageInput[]) {
  const requirements = inputs.map(assessRequirement).sort(compareCoverage);
  const count = (gap: CoverageGap | null) => requirements.filter((requirement) => requirement.gap === gap).length;
  return {
    totals: { requirements: requirements.length, withoutTests: count('NO_TESTS'), happyPathOnly: count('HAPPY_PATH_ONLY'), beyondHappyPath: count(null) },
    requirements,
  };
}
