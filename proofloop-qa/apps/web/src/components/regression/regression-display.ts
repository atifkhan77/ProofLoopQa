import type { ComparisonGroup, ScoredTestCase, ScoreFactor, SuiteProposal } from '@/lib/api/regression';

export const FACTOR_LABELS: Record<ScoreFactor, string> = {
  changeImpact: 'Change impact',
  requirementRisk: 'Requirement risk',
  failureHistory: 'Failure history',
  openDefects: 'Open defects',
  staleness: 'Time since last run',
  priority: 'Priority',
};

export const GROUP_LABELS: Record<ComparisonGroup, { title: string; description: string }> = {
  newlyFailing: { title: 'Newly failing', description: 'Passed in the baseline, failed now.' },
  stillFailing: { title: 'Still failing', description: 'Failed in both cycles.' },
  fixed: { title: 'Fixed', description: 'Failed in the baseline, passed now.' },
  stillPassing: { title: 'Still passing', description: 'Passed in both cycles.' },
  notComparable: { title: 'Not comparable', description: 'Pending, skipped or blocked in at least one cycle.' },
  added: { title: 'Added', description: 'Only in the compared cycle.' },
  removed: { title: 'Removed', description: 'Only in the baseline.' },
};

export interface ReviewedCoverage {
  covered: number;
  total: number;
}

/** High-risk requirements covered by the test cases that are still ticked after the review. */
export function reviewCoverage(proposal: SuiteProposal, chosen: ReadonlySet<string>): ReviewedCoverage {
  const covered = new Set(
    [...proposal.selected, ...proposal.alternatives]
      .filter(({ id, riskScore }) => chosen.has(id) && riskScore >= proposal.highRiskThreshold)
      .flatMap(({ requirement }) => requirement?.id ?? []),
  );
  return { covered: covered.size, total: proposal.coverage.highRisk.total };
}

export function describeCoverage({ covered, total }: ReviewedCoverage): string {
  if (total === 0) return 'This project has no high-risk requirements, so the selection follows the score only.';
  return `This selection covers ${covered} of ${total} high-risk requirement${total === 1 ? '' : 's'}.`;
}

export function describeLastResult({ lastResult }: Pick<ScoredTestCase, 'lastResult'>): string {
  if (!lastResult) return 'Never run';
  return `${lastResult.status === 'PASSED' ? 'Passed' : 'Failed'} ${new Date(lastResult.at).toLocaleDateString()}`;
}

/** Budget text as a whole number in range, or null. */
export function parseBudget(text: string, max: number): number | null {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}
