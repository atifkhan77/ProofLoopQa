import { prisma } from '@proofloop/prisma';

/** Period that holds every March result of the seed; the 31 days before it hold one February result. */
export const MARCH = { from: '2026-03-01', to: '2026-03-31' } as const;

export interface ReportSeed {
  projectId: string;
  paymentsId: string;
  accountsId: string;
  secondCycleId: string;
}

const at = (iso: string) => new Date(iso);
const TEXT = { description: 'd', priority: 'HIGH', businessCriticality: 'HIGH' };

async function seedCases(projectId: string, paymentsId: string, accountsId: string) {
  const requirement = (reqId: string, title: string, moduleId: string) => prisma.requirement.create({ data: { reqId, title, moduleId, projectId, ...TEXT } });
  const testCase = (tcId: string, requirementId?: string, automationStatus = 'MANUAL') =>
    prisma.testCase.create({ data: { tcId, title: `${tcId} title`, priority: 'HIGH', testType: 'UI', automationStatus, projectId, requirementId } });
  const cards = await requirement('REQ-1', '=1+1 card payments', paymentsId);
  const refunds = await requirement('REQ-2', 'Refunds', paymentsId);
  await requirement('REQ-3', 'Vouchers', paymentsId); // no test case
  const login = await requirement('REQ-4', 'Login', accountsId);
  const cases = [
    await testCase('TC-1', cards.id),
    await testCase('TC-2', cards.id),
    await testCase('TC-3', refunds.id),
    await testCase('TC-4', login.id),
    await testCase('TC-5', undefined, 'AUTOMATED'),
  ];
  await prisma.risk.create({ data: { title: 'Account takeover', description: 'd', probability: 5, impact: 5, riskScore: 25, level: 'CRITICAL', requirementId: login.id } });
  await prisma.risk.create({ data: { title: 'Rounding', description: 'd', probability: 2, impact: 2, riskScore: 4, level: 'LOW', requirementId: cards.id } });
  return cases;
}

/** Latest results: TC-1 passed (after a failure), TC-2 blocked, TC-3 passed, TC-4 failed, TC-5 skipped. */
async function seedManualResults(projectId: string, [tc1, tc2, tc3, tc4, tc5]: { id: string }[]) {
  const cycle = (cycleId: string, name: string) => prisma.testCycle.create({ data: { cycleId, name, projectId, status: 'IN_PROGRESS' } });
  const [february, first, second] = [await cycle('CYC-1', 'February'), await cycle('CYC-2', 'Sprint 1'), await cycle('CYC-3', 'Sprint 2')];
  await prisma.testExecution.createMany({
    data: [
      { testCycleId: february.id, testCaseId: tc3.id, status: 'FAILED', executedAt: at('2026-02-10T08:00:00Z') },
      { testCycleId: first.id, testCaseId: tc1.id, status: 'FAILED', executedAt: at('2026-03-10T20:00:00Z') }, // 11 March in Karachi
      { testCycleId: first.id, testCaseId: tc2.id, status: 'BLOCKED', executedAt: at('2026-03-10T08:00:00Z') },
      { testCycleId: first.id, testCaseId: tc3.id, status: 'PASSED', executedAt: at('2026-03-10T08:00:00Z') },
      { testCycleId: first.id, testCaseId: tc4.id, status: 'FAILED', executedAt: at('2026-03-10T08:00:00Z') },
      { testCycleId: second.id, testCaseId: tc1.id, status: 'PASSED', executedAt: at('2026-03-12T08:00:00Z') },
      { testCycleId: second.id, testCaseId: tc4.id, status: 'PENDING' },
      { testCycleId: second.id, testCaseId: tc5.id, status: 'SKIPPED', executedAt: at('2026-03-12T08:00:00Z') },
    ],
  });
  return second.id;
}

async function seedMachineResults(projectId: string) {
  const createdAt = at('2026-03-10T08:00:00Z');
  const automation = await prisma.automationProject.create({ data: { name: 'Web', projectId } });
  const run = { automationProjectId: automation.id, trigger: 'MANUAL', createdAt };
  await prisma.automationExecution.createMany({
    data: [
      { ...run, runId: 'RUN-1', status: 'FAILED', failedCount: 50 },
      { ...run, runId: 'RUN-2', status: 'CANCELLED', passedCount: 7 },
    ],
  });
  const collection = await prisma.apiCollection.create({ data: { name: 'API', projectId } });
  const collectionRun = await prisma.apiCollectionRun.create({ data: { collectionId: collection.id, status: 'PASSED' } });
  const request = await prisma.apiRequest.create({ data: { name: 'Ping', method: 'GET', endpoint: '/', collectionId: collection.id } });
  const execution = { requestId: request.id, responseTime: 1, statusCode: 200, createdAt };
  await prisma.apiExecution.createMany({
    data: [
      { ...execution, status: 'PASSED', collectionRunId: collectionRun.id },
      { ...execution, status: 'PASSED', collectionRunId: collectionRun.id },
      { ...execution, status: 'FAILED' },
    ],
  });
}

async function seedDefects(projectId: string, reporterId: string, [tc1, , , tc4]: { id: string }[]) {
  const defect = { projectId, reporterId, title: 't', description: 'd' };
  await prisma.defect.createMany({
    data: [
      { ...defect, bugId: 'BUG-1', severity: 'CRITICAL', status: 'OPEN', testCaseId: tc4.id, createdAt: at('2026-03-05T08:00:00Z') },
      { ...defect, bugId: 'BUG-2', severity: 'HIGH', status: 'IN_PROGRESS', createdAt: at('2026-03-06T08:00:00Z') },
      { ...defect, bugId: 'BUG-3', severity: 'LOW', status: 'CLOSED', testCaseId: tc1.id, createdAt: at('2026-02-01T08:00:00Z'), closedAt: at('2026-03-20T08:00:00Z') },
      { ...defect, bugId: 'BUG-4', severity: 'LOW', status: 'CLOSED', createdAt: at('2025-01-01T08:00:00Z') },
      { ...defect, bugId: 'BUG-5', severity: 'MEDIUM', status: 'OPEN' }, // reported today: age 0-7 days
    ],
  });
}

/** A project with results from every source on fixed days. Written directly: the API always records "now". */
export async function seedReportProject(organizationId: string, reporterId: string, name: string): Promise<ReportSeed> {
  const project = await prisma.project.create({ data: { name, organizationId } });
  const payments = await prisma.module.create({ data: { name: 'Payments', projectId: project.id } });
  const accounts = await prisma.module.create({ data: { name: 'Accounts', projectId: project.id } });
  const cases = await seedCases(project.id, payments.id, accounts.id);
  const secondCycleId = await seedManualResults(project.id, cases);
  await seedMachineResults(project.id);
  await seedDefects(project.id, reporterId, cases);
  return { projectId: project.id, paymentsId: payments.id, accountsId: accounts.id, secondCycleId };
}
