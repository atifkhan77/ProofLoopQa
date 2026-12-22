export const TECHNIQUES = ['EQUIVALENCE_PARTITIONING', 'BOUNDARY', 'NEGATIVE', 'STATE', 'SECURITY'] as const;
export type Technique = (typeof TECHNIQUES)[number];

export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const TEST_TYPES = ['UI', 'API', 'DATABASE', 'REGRESSION', 'FUNCTIONAL', 'SECURITY'] as const;
export type Priority = (typeof PRIORITIES)[number];
export type TestType = (typeof TEST_TYPES)[number];

/** AI = written by a language model. TEMPLATE = derived from the text by fixed rules. */
export type DraftSource = 'AI' | 'TEMPLATE';

export interface DraftContent {
  title: string;
  description: string;
  preconditions: string;
  technique: Technique;
  priority: Priority;
  testType: TestType;
  steps: { action: string; expectedResult: string }[];
}

export interface RequirementText {
  reqId: string;
  title: string;
  description: string;
  priority: string;
  acceptanceCriteria: string[];
}

/** Tag stored on a saved test case, e.g. "boundary". Read back by coverage and duplicate detection. */
export const techniqueTag = (technique: Technique): string => technique.toLowerCase().replace(/_/g, '-');

const TECHNIQUE_BY_TAG = new Map<string, Technique>(TECHNIQUES.map((technique) => [techniqueTag(technique), technique]));

export const techniquesFromTags = (tags: readonly string[]): Technique[] =>
  tags.map((tag) => TECHNIQUE_BY_TAG.get(tag.toLowerCase())).filter((technique) => technique !== undefined);
