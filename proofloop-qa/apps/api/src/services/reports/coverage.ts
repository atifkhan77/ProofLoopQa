import { percent } from '../../utils/percent';

/** One requirement with the counts of its linked test cases. */
export interface RequirementRow {
  id: string;
  reqId: string;
  title: string;
  priority: string;
  moduleName: string;
  testCaseCount: number;
  /** Test cases whose latest result in the period is PASSED or FAILED. */
  executedCaseCount: number;
  passedCaseCount: number;
  criticalBugsCount: number;
}

const isExecuted = (row: RequirementRow) => row.executedCaseCount > 0;
const isPassing = (row: RequirementRow) => isExecuted(row) && row.passedCaseCount === row.executedCaseCount;
/** The release gate's rule for a covered requirement. */
const isCovered = (row: RequirementRow) => row.testCaseCount > 0 && row.criticalBugsCount === 0;

/** Counted by the database over all requirements, while the list below can be cut. */
export interface CoverageCounts {
  total: number;
  linked: number;
  executed: number;
  passing: number;
  covered: number;
}

export function buildCoverage(counts: CoverageCounts, rows: readonly RequirementRow[]) {
  const share = (count: number) => ({ count, rate: percent(count, counts.total) });
  return {
    totalRequirements: counts.total,
    withTestCase: share(counts.linked),
    executed: share(counts.executed),
    passing: share(counts.passing),
    coveredRequirements: counts.covered,
    coverageRate: percent(counts.covered, counts.total),
    uncoveredNoTestCases: counts.total - counts.linked,
    blockedByCriticalBugs: counts.linked - counts.covered,
    /** True: `requirements` holds only the first ones. The counts and rates always cover all of them. */
    isTruncated: rows.length < counts.total,
    requirements: rows.map((row) => ({ ...row, isCovered: isCovered(row), isExecuted: isExecuted(row), isPassing: isPassing(row) })),
  };
}

export type CoverageReport = ReturnType<typeof buildCoverage>;
