import { API_ORIGIN } from './helpers/env';
import { MARCH, seedReportProject, type ReportSeed } from './helpers/report-seed';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Reports API: metric definitions, period and filters, agreement with the release gate, CSV, tenancy. */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E Reports ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let seed: ReportSeed;
let emptyProjectId: string;
let otherSeed: ReportSeed;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-reports-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E2E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  const context = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  return { id: user.id as string, organizationId: user.organizationId as string, context };
}

const reportUrl = (projectId: string, params: Record<string, string> = {}) => `projects/${projectId}/reports?${new URLSearchParams(params)}`;

async function getReport(params: Record<string, string> = MARCH, projectId = seed.projectId) {
  const res = await admin.get(reportUrl(projectId, params));
  expect(res.status()).toBe(200);
  return res.json();
}

async function getCsv(section: string, params: Record<string, string> = MARCH) {
  const res = await admin.get(`projects/${seed.projectId}/reports/export?${new URLSearchParams({ section, ...params })}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  return { text: await res.text(), headers: res.headers() };
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  admin = a.context;
  const v = await register('viewer');
  viewer = v.context;
  await prisma.user.update({ where: { id: v.id }, data: { role: 'VIEWER', organizationId: a.organizationId } });
  const o = await register('other');
  other = o.context;
  seed = await seedReportProject(a.organizationId, a.id, `Reports ${runId}`);
  otherSeed = await seedReportProject(o.organizationId, o.id, `Other reports ${runId}`);
  emptyProjectId = (await prisma.project.create({ data: { name: `Empty ${runId}`, organizationId: a.organizationId } })).id;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, viewer, other].map((context) => context?.dispose()));
  await prisma.defect.deleteMany({ where: { project: { organization: { name: { startsWith: ORG_PREFIX } } } } });
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('report_emptyProject_ratesAreNullNotZero', async () => {
  const { summary, requirementCoverage, automation, execution } = await getReport({}, emptyProjectId);

  expect(summary).toMatchObject({ overallPassRate: null, requirementCoverageRate: null, automationRate: null, totalExecuted: 0 });
  expect(requirementCoverage).toMatchObject({ coverageRate: null, withTestCase: { count: 0, rate: null }, executed: { rate: null }, passing: { rate: null } });
  expect(automation.rate).toBeNull();
  expect(execution.sources.automation).toMatchObject({ total: 0, passRate: null });
});

test('report_withoutDates_coversTheLast30Days', async () => {
  const { period, summary, passRateTimeline } = await getReport({});

  expect(period).toMatchObject({ days: 30, timeZone: 'UTC' });
  expect(period.to).toBe(new Date().toISOString().slice(0, 10));
  expect(summary.totalExecuted).toBe(0); // the results are from March
  expect(passRateTimeline).toEqual([]);
});

test('report_passRate_usesLatestResultPerTestCase', async () => {
  const { summary } = await getReport();

  expect(summary).toMatchObject({ totalExecuted: 5, totalPassed: 2, totalFailed: 1, totalBlocked: 1, totalSkipped: 1, overallPassRate: 40 });
});

test('report_sources_areCountedSeparately', async () => {
  const { execution } = await getReport();

  expect(execution.sources).toMatchObject({
    manual: { passed: 2, failed: 2, blocked: 1, skipped: 1, total: 6, passRate: 33 },
    automation: { failed: 50, total: 50, passRate: 0, runs: { passed: 0, failed: 1 } },
    apiCollection: { passed: 2, total: 2, passRate: 100 },
    apiAdhoc: { failed: 1, total: 1, passRate: 0 },
  });
  expect(execution.buckets).toHaveLength(31);
});

test('report_timeline_keepsBlockedAndCutsDaysInTheGivenZone', async () => {
  const days = async (tz: string) =>
    (await getReport({ ...MARCH, tz })).passRateTimeline.map((day: { date: string; blocked: number; total: number }) => [day.date, day.blocked, day.total]);

  expect(await days('UTC')).toEqual([['2026-03-10', 1, 4], ['2026-03-12', 0, 2]]);
  expect(await days('Asia/Karachi')).toEqual([['2026-03-10', 1, 3], ['2026-03-11', 0, 1], ['2026-03-12', 0, 2]]);
});

test('report_periodEdges_includeBothDays', async () => {
  const total = async (from: string, to: string) => (await getReport({ from, to })).execution.sources.manual.total;

  expect(await total('2026-03-10', '2026-03-12')).toBe(6);
  expect(await total('2026-03-11', '2026-03-11')).toBe(0);
  expect(await total('2026-03-12', '2026-03-12')).toBe(2);
});

test('report_longRange_isGroupedByWeek', async () => {
  const { execution } = await getReport({ from: '2026-01-01', to: '2026-12-31' });

  expect(execution.granularity).toBe('week');
  const week = execution.buckets.find((bucket: { from: string }) => bucket.from === '2026-03-09');
  expect(week.to).toBe('2026-03-15');
  expect(week.sources.manual.total).toBe(6);
});

test('report_comparison_usesThePreviousPeriodOfEqualLength', async () => {
  const { period, comparison } = await getReport();
  const metric = (key: string) => comparison.find((item: { key: string }) => item.key === key);

  expect(period).toMatchObject({ days: 31, previousFrom: '2026-01-29', previousTo: '2026-02-28' });
  expect(metric('passRate')).toMatchObject({ current: 40, previous: 0, change: 40 });
  expect(metric('manualResults')).toMatchObject({ current: 6, previous: 1, change: 5 });
  expect(metric('automatedPassed')).toMatchObject({ current: 0, previous: null, change: null });
  expect(metric('defectsOpened')).toMatchObject({ current: 2, previous: 1, change: 1 });
  expect(metric('defectsClosed')).toMatchObject({ current: 1, previous: 0, change: 1 });
});

test('report_coverage_separatesLinkedExecutedAndPassing', async () => {
  const { requirementCoverage: coverage } = await getReport();

  expect(coverage).toMatchObject({
    totalRequirements: 4,
    withTestCase: { count: 3, rate: 75 },
    executed: { count: 3, rate: 75 },
    passing: { count: 2, rate: 50 },
    coveredRequirements: 2,
    coverageRate: 50,
    uncoveredNoTestCases: 1,
    blockedByCriticalBugs: 1,
    isTruncated: false,
  });
  const cards = coverage.requirements.find((r: { reqId: string }) => r.reqId === 'REQ-1');
  expect(cards).toMatchObject({ testCaseCount: 2, executedCaseCount: 1, passedCaseCount: 1, isPassing: true }); // the blocked case proves nothing
});

test('report_defects_unassignedOnesKeepTheirSeverity', async () => {
  const { defectDensity } = await getReport();
  const module = (id: string) => defectDensity.modules.find((item: { id: string }) => item.id === id);

  expect(defectDensity).toMatchObject({ totalActiveBugs: 3, opened: 2, closed: 1, closedWithoutDate: 1 });
  expect(module('unassigned')).toMatchObject({ activeBugs: 2, highBugs: 1, mediumBugs: 1, criticalBugs: 0, density: null });
  expect(module(seed.accountsId)).toMatchObject({ activeBugs: 1, criticalBugs: 1, density: 1 });
  expect(module(seed.paymentsId)).toMatchObject({ activeBugs: 0, density: 0 });
  expect(defectDensity.ageing[0]).toMatchObject({ bucket: '0-7', activeBugs: 1, mediumBugs: 1 });
});

test('report_automationAndRisks_showCurrentState', async () => {
  const { automation, risks, summary } = await getReport();

  expect(automation).toMatchObject({ total: 5, automated: 1, manual: 4, rate: 20 });
  expect(risks).toMatchObject({ activeRisks: 2, inherentTotal: 29, exposedRequirements: 2 });
  expect(risks.requirements[0]).toMatchObject({ reqId: 'REQ-4', exposure: 25, failingTestCases: 1 });
  expect(summary.activeTestCycles).toBe(3);
});

test('report_moduleFilter_limitsEveryFigureAndDropsProjectWideSources', async () => {
  const report = await getReport({ ...MARCH, moduleId: seed.accountsId });

  expect(report.filters.module).toEqual({ id: seed.accountsId, name: 'Accounts' });
  expect(report.summary).toMatchObject({ totalRequirements: 1, totalExecuted: 1, overallPassRate: 0, activeDefects: 1, totalTestCases: 1 });
  expect(report.execution.sources).toMatchObject({ automation: null, apiCollection: null, apiAdhoc: null });
  expect(report.risks.activeRisks).toBe(1);
});

test('report_testCycleFilter_limitsResultsOnly', async () => {
  const { summary, requirementCoverage, defectDensity } = await getReport({ ...MARCH, testCycleId: seed.secondCycleId });

  expect(summary).toMatchObject({ totalExecuted: 2, totalPassed: 1, overallPassRate: 50 }); // the pending result does not count
  expect(requirementCoverage).toMatchObject({ withTestCase: { count: 3 }, executed: { count: 1 } });
  expect(defectDensity.totalActiveBugs).toBe(3);
});

test('report_rangeWithEveryResult_equalsTheReleaseGate', async () => {
  const { summary } = await getReport({ from: '2026-01-01', to: '2026-12-31' });
  const gate = await admin.get(`projects/${seed.projectId}/quality-gate/evaluate`);
  expect(gate.status()).toBe(200);
  const { metrics } = await gate.json();

  expect(metrics.overallPassRate).toBe(40);
  expect({
    passRate: summary.overallPassRate, passed: summary.totalPassed, executed: summary.totalExecuted,
    coverage: summary.requirementCoverageRate, covered: summary.coveredRequirements, critical: summary.criticalDefects,
  }).toEqual({
    passRate: metrics.overallPassRate, passed: metrics.passedTestCases, executed: metrics.executedTestCases,
    coverage: metrics.requirementCoverageRate, covered: metrics.coveredRequirements, critical: metrics.activeCriticalDefects,
  });
});

test('report_invalidQuery_returns400WithField', async () => {
  const cases: [Record<string, string>, string][] = [
    [{ from: '2026-02-30' }, 'from'],
    [{ from: '2026-03-02', to: '2026-03-01' }, 'from'],
    [{ from: '2025-01-01', to: '2026-01-02' }, 'to'],
    [{ tz: 'Mars/Base' }, 'tz'],
  ];
  for (const [params, field] of cases) {
    const res = await admin.get(reportUrl(seed.projectId, params));
    expect(res.status()).toBe(400);
    expect(Object.keys((await res.json()).details)).toEqual([field]);
  }
  expect((await admin.get(`projects/${seed.projectId}/reports/export?section=everything`)).status()).toBe(400);
});

test('report_foreignIds_return404', async () => {
  const foreign = [
    reportUrl(otherSeed.projectId),
    `projects/${otherSeed.projectId}/reports/export?section=coverage`,
    reportUrl(seed.projectId, { moduleId: otherSeed.paymentsId }),
    reportUrl(seed.projectId, { testCycleId: otherSeed.secondCycleId }),
  ];
  for (const url of foreign) expect((await admin.get(url)).status()).toBe(404);
});

test('report_roles_viewerReadsAndAnonymousIsRejected', async () => {
  expect((await viewer.get(reportUrl(seed.projectId, MARCH))).status()).toBe(200);
  expect((await viewer.get(`projects/${seed.projectId}/reports/export?section=summary`)).status()).toBe(200);
  expect((await anon.get(reportUrl(seed.projectId))).status()).toBe(401);
  expect((await anon.get(`projects/${seed.projectId}/reports/export?section=summary`)).status()).toBe(401);
});

test('export_everySection_matchesTheReport', async () => {
  const coverage = await getCsv('coverage');
  expect(coverage.headers['content-disposition']).toBe('attachment; filename="report-coverage-2026-03-01-2026-03-31.csv"');
  expect(coverage.text).toContain(`"REQ-1","'=1+1 card payments","Payments"`);

  expect((await getCsv('summary')).text).toContain('"Pass rate (%)",40,0,40,');
  expect((await getCsv('execution')).text).toContain('"2026-03-10","2026-03-10","Automated tests",0,50,0,0,50,0,0,1');
  expect((await getCsv('defects')).text).toContain('"Module","Unassigned / Ad-hoc",2,0,1,1,0,0,""');
  expect((await getCsv('automation')).text).toContain('"Without requirement",1,1,0,0,100');
  expect((await getCsv('risks')).text).toContain('"REQ-4","Login","Accounts","HIGH",1,25,"CRITICAL",25,1,1');
});
