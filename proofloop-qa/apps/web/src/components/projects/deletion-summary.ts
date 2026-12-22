import type { ProjectContent } from '@/lib/api/projects';

const LABELS: Record<keyof ProjectContent, [singular: string, plural: string]> = {
  modules: ['module', 'modules'],
  requirements: ['requirement', 'requirements'],
  risks: ['risk', 'risks'],
  testCases: ['test case', 'test cases'],
  testCycles: ['test cycle', 'test cycles'],
  defects: ['defect', 'defects'],
  automationProjects: ['automation project', 'automation projects'],
  automationRuns: ['automation run', 'automation runs'],
  apiCollections: ['API collection', 'API collections'],
  environments: ['environment', 'environments'],
  gateEvaluations: ['quality gate evaluation', 'quality gate evaluations'],
};

/** What is lost, e.g. ["1 module", "4 test cases"]; kinds without items are left out. */
export const listDeletedContent = (counts: ProjectContent): string[] =>
  (Object.keys(LABELS) as (keyof ProjectContent)[])
    .filter((key) => counts[key] > 0)
    .map((key) => `${counts[key]} ${LABELS[key][counts[key] === 1 ? 0 : 1]}`);
