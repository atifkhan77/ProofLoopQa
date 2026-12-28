import { expect, test } from '@playwright/test';
import { prisma, type Defect } from '@proofloop/prisma';
import { encryptSecret, VAULT_CONTEXT } from '@proofloop/shared';
import type { AuthUser } from '../../apps/api/src/middlewares/auth.middleware';
import { createJiraIssueForDefect } from '../../apps/api/src/services/integration.service';
import type { OutboundRequest, Transport } from '../../apps/api/src/services/integrations/http-delivery';
import { loadJiraConfig, pullDefect, pullProject, pushDefect } from '../../apps/api/src/services/integrations/jira-sync.service';

/**
 * Jira two-way sync against the real database with an injected transport: Jira credentials are
 * only sent over https, so a local http server cannot stand in for Jira.
 */

const runId = Date.now();
const ORG_NAME = `E2E JiraSync ${runId}`;
const TOKEN = 'test-fake-jira-token-67890';

test.describe.configure({ mode: 'serial' });

let actor: AuthUser;
let projectId: string;
let nextBug = 1;

test.beforeAll(async () => {
  const org = await prisma.organization.create({ data: { name: ORG_NAME } });
  const user = await prisma.user.create({
    data: { email: `e2e-jirasync-${runId}@example.com`, passwordHash: 'unusable', firstName: 'J', lastName: 'S', role: 'ADMIN', organizationId: org.id },
  });
  actor = { id: user.id, role: 'ADMIN', organizationId: org.id };
});

test.beforeEach(async () => {
  const project = await prisma.project.create({ data: { name: `Sync ${nextBug}`, organizationId: actor.organizationId } });
  projectId = project.id;
  await prisma.integration.create({
    data: {
      projectId, type: 'JIRA', enabled: true, jiraHost: 'https://jira.example.com', jiraEmail: 'bot@example.com',
      jiraApiToken: encryptSecret(TOKEN, VAULT_CONTEXT.jiraToken), jiraProjectKey: 'PROJ', jiraIssueType: 'Bug',
    },
  });
});

test.afterAll(async () => {
  await prisma.defect.deleteMany({ where: { project: { organization: { name: ORG_NAME } } } });
  await prisma.organization.deleteMany({ where: { name: ORG_NAME } });
  await prisma.$disconnect();
});

const createDefect = (data: Partial<Defect> = {}) =>
  prisma.defect.create({
    data: { bugId: `BUG-${nextBug++}`, title: 'T', description: 'D', severity: 'LOW', status: 'OPEN', projectId, reporterId: actor.id, ...data, rootCauseAnalysis: undefined },
  });
const reload = (defect: Defect) => prisma.defect.findUniqueOrThrow({ where: { id: defect.id } });
const actionsOf = async (defect: Defect) =>
  (await prisma.auditLog.findMany({ where: { entityId: defect.id }, orderBy: { createdAt: 'asc' } })).map((entry) => entry.action);

/** Jira that creates PROJ-1, PROJ-2, ... and reports one status for every issue. */
function fakeJira(status = { name: 'To Do', category: 'new', changedAt: new Date(Date.now() + 60_000) as Date | null }) {
  const requests: OutboundRequest[] = [];
  const transport: Transport = async (request) => {
    requests.push(request);
    await new Promise((resolve) => setImmediate(resolve));
    if (request.method === 'POST') return { status: 201, data: { key: `PROJ-${requests.length}` } };
    const fields = { status: { name: status.name, statusCategory: { key: status.category } }, statuscategorychangedate: status.changedAt?.toISOString() };
    return { status: 200, data: { fields } };
  };
  return { requests, transport };
}
const later = () => new Date(Date.now() + 60_000);

test('racingPushes_createOneIssue', async () => {
  // Arrange
  const defect = await createDefect();
  const jira = fakeJira();

  // Act: manual requests race with the automatic push of a new defect
  const results = await Promise.allSettled([
    pushDefect(actor, projectId, defect, jira.transport),
    pushDefect(actor, projectId, defect, jira.transport),
    createJiraIssueForDefect(projectId, defect, jira.transport),
  ]);

  // Assert
  expect(results.length).toBe(3);
  expect(jira.requests).toHaveLength(1);
  const saved = await reload(defect);
  expect(saved.jiraTicketId).toBe('PROJ-1');
  expect(saved.jiraStatus).toBeNull();
  expect(saved.updatedAt).toEqual(defect.updatedAt); // open edit forms stay valid
  expect(await actionsOf(defect)).toEqual(['defect.jira_linked']);
});

test('linkedDefect_isNotPushedAgain', async () => {
  // Arrange
  const defect = await createDefect({ jiraTicketId: 'PROJ-50' });
  const jira = fakeJira();

  // Act
  const key = await createJiraIssueForDefect(projectId, defect, jira.transport);

  // Assert
  expect(key).toBe('PROJ-50');
  expect(jira.requests).toHaveLength(0);
});

test('failedPush_releasesClaim_nextAttemptSucceeds', async () => {
  // Arrange
  const defect = await createDefect();
  const refused: Transport = async () => ({ status: 401, data: null });

  // Act
  const failure = await pushDefect(actor, projectId, defect, refused).catch((error: Error) => error);
  const afterFailure = await reload(defect);
  const retry = await pushDefect(actor, projectId, defect, fakeJira().transport);

  // Assert
  expect((failure as Error).message).toMatch(/refused the credentials/);
  expect((failure as Error).message).not.toContain(TOKEN);
  expect([afterFailure.jiraStatus, afterFailure.jiraSyncedAt]).toEqual([null, null]);
  expect(retry).toEqual({ issueKey: 'PROJ-1', created: true });
});

test('timeoutOfPush_isMarkedUnconfirmed', async () => {
  // Arrange
  const defect = await createDefect();
  const timeout: Transport = async () => {
    throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
  };

  // Act
  const failure = await pushDefect(actor, projectId, defect, timeout).catch((error: Error) => error);

  // Assert
  expect((failure as Error).message).toMatch(/Check there/);
  expect((await reload(defect)).jiraStatus).toBe('UNCONFIRMED');
});

test('claimOfDeadProcess_expires', async () => {
  // Arrange
  const fresh = await createDefect({ jiraStatus: 'SYNCING', jiraSyncedAt: new Date() });
  const stale = await createDefect({ jiraStatus: 'SYNCING', jiraSyncedAt: new Date(Date.now() - 5 * 60_000) });

  // Act
  const blocked = await pushDefect(actor, projectId, fresh, fakeJira().transport).catch((error: Error) => error);
  const resumed = await pushDefect(actor, projectId, stale, fakeJira().transport);

  // Assert
  expect(blocked).toMatchObject({ status: 409 });
  expect(resumed.created).toBe(true);
});

test('pullWithoutApply_storesJiraStatusOnly', async () => {
  // Arrange
  const defect = await createDefect({ jiraTicketId: 'PROJ-1' });
  const jira = fakeJira({ name: 'Shipped', category: 'done', changedAt: later() });

  // Act
  const result = await pullDefect(actor, await loadJiraConfig(projectId), defect, false, jira.transport);

  // Assert
  expect(result).toMatchObject({ outcome: 'different', status: 'OPEN', jiraStatus: 'Shipped' });
  const saved = await reload(defect);
  expect(saved).toMatchObject({ status: 'OPEN', jiraStatus: 'Shipped', closedAt: null });
  expect(saved.jiraSyncedAt).not.toBeNull();
  expect(saved.updatedAt).toEqual(defect.updatedAt);
});

test('pullWithApply_closesDefect_andReopensThroughWorkflow', async () => {
  // Arrange
  const defect = await createDefect({ jiraTicketId: 'PROJ-1' });
  const config = await loadJiraConfig(projectId);

  // Act
  await pullDefect(actor, config, defect, true, fakeJira({ name: 'Done', category: 'done', changedAt: later() }).transport);
  const closed = await reload(defect);
  await pullDefect(actor, config, closed, true, fakeJira({ name: 'Doing', category: 'indeterminate', changedAt: later() }).transport);
  const reopened = await reload(defect);

  // Assert
  expect(closed.status).toBe('CLOSED');
  expect(closed.closedAt).not.toBeNull();
  expect(reopened).toMatchObject({ status: 'IN_PROGRESS', closedAt: null, jiraStatus: 'Doing' });
  expect((await actionsOf(defect)).sort()).toEqual(['defect.reopened', 'defect.updated', 'defect.updated']);
});

test('localStatusChangedAfterJira_isKept', async () => {
  // Arrange: Jira moved first, then a user changed the status in ProofLoop
  const defect = await createDefect({ jiraTicketId: 'PROJ-1', status: 'IN_PROGRESS', createdAt: new Date(Date.now() - 3_600_000) });
  await prisma.auditLog.create({
    data: { action: 'defect.updated', entityType: 'Defect', entityId: defect.id, userId: actor.id, projectId, organizationId: actor.organizationId, details: { changes: { status: { from: 'OPEN', to: 'IN_PROGRESS' } } } },
  });
  const jira = fakeJira({ name: 'Done', category: 'done', changedAt: new Date(Date.now() - 60_000) });

  // Act
  const result = await pullDefect(actor, await loadJiraConfig(projectId), defect, true, jira.transport);

  // Assert
  expect(result.outcome).toBe('local_newer');
  expect((await reload(defect)).status).toBe('IN_PROGRESS');
});

test('statusTakenFromJira_doesNotCountAsLocalChange', async () => {
  // Arrange: the second move in Jira happened before the first one was applied here
  const defect = await createDefect({ jiraTicketId: 'PROJ-1', createdAt: new Date(Date.now() - 3_600_000) });
  const config = await loadJiraConfig(projectId);
  await pullDefect(actor, config, defect, true, fakeJira({ name: 'Doing', category: 'indeterminate', changedAt: new Date(Date.now() - 60_000) }).transport);

  // Act
  const result = await pullDefect(actor, config, defect, true, fakeJira({ name: 'Done', category: 'done', changedAt: new Date(Date.now() - 30_000) }).transport);

  // Assert
  expect(result).toMatchObject({ outcome: 'applied', status: 'CLOSED' });
});

test('projectSync_isPagedAndBoundedInConcurrency', async () => {
  // Arrange
  for (let i = 0; i < 30; i++) await createDefect({ jiraTicketId: `PROJ-${i + 1}` });
  const jira = fakeJira();
  let active = 0;
  let peak = 0;
  const transport: Transport = async (request) => {
    peak = Math.max(peak, ++active);
    try {
      return await jira.transport(request);
    } finally {
      active--;
    }
  };

  // Act
  const first = await pullProject(actor, projectId, { applyStatus: false }, transport);
  const second = await pullProject(actor, projectId, { applyStatus: false, cursor: first.nextCursor! }, transport);

  // Assert
  expect([first.results.length, second.results.length, second.nextCursor]).toEqual([25, 5, null]);
  expect(new Set(jira.requests.map((request) => request.url)).size).toBe(30);
  expect(peak).toBeLessThanOrEqual(5);
});

test('projectSync_refusedCredentials_stopsEarly_missingIssueDoesNot', async () => {
  // Arrange
  for (let i = 0; i < 12; i++) await createDefect({ jiraTicketId: `PROJ-${i + 1}` });

  // Act
  const refused = await pullProject(actor, projectId, { applyStatus: true }, async () => ({ status: 401, data: null }));
  const missing = await pullProject(actor, projectId, { applyStatus: true }, async () => ({ status: 404, data: null }));

  // Assert
  expect(refused.stoppedReason).toMatch(/refused the credentials/);
  expect(refused.results.length).toBeLessThanOrEqual(5);
  expect(missing.stoppedReason).toBeNull();
  expect(missing.results).toHaveLength(12);
});
