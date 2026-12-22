import { prisma } from '../../db';
import { percent } from '../../utils/percent';
import { toCsv, type CsvRow } from './csv';

export interface LatestResult {
  testCaseId: string;
  status: string;
  executedAt: Date | null;
  cycleId: string;
}

/** Most recent recorded result per test case of a project, from its test cycles. PENDING is not a result. */
async function getLatestResults(projectId: string): Promise<Map<string, LatestResult>> {
  const rows = await prisma.$queryRaw<LatestResult[]>`
    SELECT DISTINCT ON (e."testCaseId") e."testCaseId", e."status", e."executedAt", c."cycleId"
    FROM "TestExecution" e
    JOIN "TestCycle" c ON c."id" = e."testCycleId"
    WHERE c."projectId" = ${projectId} AND e."status" <> 'PENDING'
    ORDER BY e."testCaseId", COALESCE(e."executedAt", e."updatedAt") DESC, e."id"`;
  return new Map(rows.map((row) => [row.testCaseId, row]));
}

const testCaseFields = { id: true, tcId: true, title: true, testType: true, automationStatus: true } as const;

/**
 * Requirement Traceability Matrix: every requirement in the project with its
 * module, risks and linked test cases, plus precomputed coverage flags.
 * Standalone test cases (no requirement) are listed by getCoverageGaps (DATA-13).
 *
 * activeDefects: non-CLOSED defects reached through the requirement's test cases
 * (requirement -> test case -> defect). Defects without a test case, or on a standalone
 * test case, cannot be attributed to a requirement and are not counted here.
 */
export async function getMatrix(projectId: string) {
  const [requirements, latest] = await Promise.all([
    prisma.requirement.findMany({
      where: { projectId },
      include: {
        module: { select: { id: true, name: true } },
        risks: {
          select: { id: true, title: true, level: true, riskScore: true },
          orderBy: { riskScore: 'desc' },
        },
        testCases: {
          select: {
            ...testCaseFields,
            // Only active defects are needed; filter in the query, not after fetching.
            defects: {
              where: { status: { not: 'CLOSED' } },
              select: { id: true, bugId: true, title: true, status: true, severity: true },
              orderBy: { bugId: 'asc' },
            },
          },
          orderBy: { tcId: 'asc' },
        },
      },
      // Group by module name, then reqId. Note: string ordering, so 'REQ-10' sorts before 'REQ-2'.
      orderBy: [{ module: { name: 'asc' } }, { reqId: 'asc' }],
    }),
    getLatestResults(projectId),
  ]);

  return requirements.map((r) => {
    // A defect has at most one test case, and a test case one requirement: no duplicates.
    const activeDefects = r.testCases.flatMap((tc) => tc.defects);
    // Keep the testCases payload as before (without the nested defects).
    const testCases = r.testCases.map(({ defects: _defects, ...tc }) => tc);
    return {
      ...r,
      testCases,
      // Next to testCases, not inside: that payload is a fixed contract. Only test cases with a result appear.
      latestResults: testCases.flatMap((tc) => latest.get(tc.id) ?? []),
      activeDefects,
      hasTestCoverage: testCases.length > 0,
      hasRisksIdentified: r.risks.length > 0,
      hasActiveDefects: activeDefects.length > 0,
    };
  });
}

/** Both directions of missing traceability: untested requirements and test cases that prove no requirement. */
export async function getCoverageGaps(projectId: string) {
  const [totalRequirements, requirementsWithoutTests, standalone, latest] = await Promise.all([
    prisma.requirement.count({ where: { projectId } }),
    prisma.requirement.findMany({
      where: { projectId, testCases: { none: {} } },
      select: { id: true, reqId: true, title: true, priority: true, businessCriticality: true, status: true, module: { select: { id: true, name: true } } },
      orderBy: { reqId: 'asc' },
    }),
    prisma.testCase.findMany({
      where: { projectId, requirementId: null },
      select: { ...testCaseFields, priority: true },
      orderBy: { tcId: 'asc' },
    }),
    getLatestResults(projectId),
  ]);
  return {
    totalRequirements,
    coveragePercent: coveragePercent(totalRequirements, requirementsWithoutTests.length),
    requirementsWithoutTests,
    testCasesWithoutRequirement: standalone.map((tc) => ({ ...tc, latestResult: latest.get(tc.id) ?? null })),
  };
}

/** Rounded down, so 100 always means that nothing is missing. Null without requirements. */
export const coveragePercent = (total: number, uncovered: number): number | null =>
  percent(total - uncovered, total);

const CSV_HEADER = [
  'Module', 'Requirement ID', 'Requirement', 'Status', 'Priority', 'Business Criticality', 'Risks',
  'Test Case ID', 'Test Case', 'Test Type', 'Automation Status', 'Latest Result', 'Executed At', 'Active Defects',
];

type Matrix = Awaited<ReturnType<typeof getMatrix>>;
type Gaps = Awaited<ReturnType<typeof getCoverageGaps>>;

/** One row per requirement and test case; requirements without tests and standalone test cases get a row of their own. */
export async function getTraceabilityCsv(projectId: string): Promise<string> {
  const [matrix, gaps] = await Promise.all([getMatrix(projectId), getCoverageGaps(projectId)]);
  return toCsv(CSV_HEADER, [...matrix.flatMap(requirementRows), ...gaps.testCasesWithoutRequirement.map(standaloneRow)]);
}

function requirementRows(r: Matrix[number]): CsvRow[] {
  const risks = r.risks.map((risk) => `[${risk.level}] ${risk.title}`).join('; ');
  const defects = r.activeDefects.map((defect) => defect.bugId).join('; ');
  const own = [r.module.name, r.reqId, r.title, r.status, r.priority, r.businessCriticality, risks];
  if (r.testCases.length === 0) return [[...own, '', '', '', '', '', '', defects]];
  const results = new Map(r.latestResults.map((result) => [result.testCaseId, result]));
  return r.testCases.map((tc) => [...own, ...testCaseCells(tc, results.get(tc.id)), defects]);
}

const standaloneRow = (tc: Gaps['testCasesWithoutRequirement'][number]): CsvRow => [
  '', '', '', '', '', '', '', ...testCaseCells(tc, tc.latestResult), '',
];

const testCaseCells = (
  tc: { tcId: string; title: string; testType: string; automationStatus: string },
  result: LatestResult | null | undefined,
) => [tc.tcId, tc.title, tc.testType, tc.automationStatus, result?.status ?? 'NOT RUN', result?.executedAt?.toISOString() ?? ''];
