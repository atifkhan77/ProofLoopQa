import { percent } from './numbers';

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

const isTested = (row: RequirementRow) => row.testCaseCount > 0;
const isExecuted = (row: RequirementRow) => row.executedCaseCount > 0;
const isPassing = (row: RequirementRow) => isExecuted(row) && row.passedCaseCount === row.executedCaseCount;
const isUnblocked = (row: RequirementRow) => isTested(row) && row.criticalBugsCount === 0;

export function buildCoverage(rows: readonly RequirementRow[]) {
  const share = (matches: (row: RequirementRow) => boolean) => {
    const count = rows.filter(matches).length;
    return { count, rate: percent(count, rows.length) };
  };
  const unblocked = share(isUnblocked);
  const withTestCase = share(isTested);
  return {
    totalRequirements: rows.length,
    withTestCase,
    executed: share(isExecuted),
    passing: share(isPassing),
    coveredRequirements: unblocked.count,
    coverageRate: unblocked.rate,
    uncoveredNoTestCases: rows.length - withTestCase.count,
    blockedByCriticalBugs: withTestCase.count - unblocked.count,
    requirements: rows.map((row) => ({ ...row, isCovered: isUnblocked(row), isExecuted: isExecuted(row), isPassing: isPassing(row) })),
  };
}

export type CoverageReport = ReturnType<typeof buildCoverage>;
