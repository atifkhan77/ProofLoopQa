import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getExecutionEvidence, getProjectEvidence } from '../src/controllers/evidence.controller';
import type { AuthRequest } from '../src/middlewares/auth.middleware';

const db = vi.hoisted(() => ({
  project: { findFirst: vi.fn() },
  automationExecution: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
}));
vi.mock('../src/db', () => ({ prisma: db }));

const EXECUTION_ID = '11111111-1111-4111-8111-111111111111';
const failedRunWithoutArtifacts = {
  id: EXECUTION_ID,
  runId: 'RUN-001',
  status: 'FAILED',
  trigger: 'MANUAL',
  passedCount: 0,
  failedCount: 1,
  skippedCount: 0,
  logUrl: null,
  logs: null,
  rootCauseHypothesis: null,
  artifacts: null,
  startTime: null,
  endTime: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  automationProject: { id: 'suite', name: 'Suite', framework: 'PLAYWRIGHT', projectId: 'project' },
  projectEnvironment: null,
};

function fakeResponse() {
  const json = vi.fn();
  const res = { json, setHeader: vi.fn(), status: vi.fn().mockReturnThis() };
  return { res: res as unknown as Response, json };
}
const requestFor = (params: Record<string, string>) =>
  ({ params, query: {}, user: { id: 'user', role: 'ADMIN', organizationId: 'org' } }) as unknown as AuthRequest;

beforeEach(() => {
  vi.resetAllMocks();
  db.project.findFirst.mockResolvedValue({ id: 'project', organizationId: 'org' });
  db.automationExecution.findMany.mockResolvedValue([failedRunWithoutArtifacts]);
  db.automationExecution.count.mockResolvedValue(1);
  db.automationExecution.findFirst.mockResolvedValue(failedRunWithoutArtifacts);
});

describe('evidence of a failed run that stored no artifacts', () => {
  it('getProjectEvidence_runWithoutArtifacts_listsNoFabricatedFiles', async () => {
    const { res, json } = fakeResponse();

    await getProjectEvidence(requestFor({ projectId: 'project' }), res);

    expect(json.mock.calls[0][0][0]).toMatchObject({ id: EXECUTION_ID, artifacts: [] });
  });

  it('getExecutionEvidence_runWithoutArtifacts_listsNoFabricatedFiles', async () => {
    const { res, json } = fakeResponse();

    await getExecutionEvidence(requestFor({ executionId: EXECUTION_ID }), res);

    expect(json.mock.calls[0][0]).toMatchObject({ executionId: EXECUTION_ID, artifacts: [] });
  });
});
