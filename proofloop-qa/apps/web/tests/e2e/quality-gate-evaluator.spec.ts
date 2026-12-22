import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/**
 * Quality Gate Evaluation Engine Tests
 * Tests calculation thresholds: requirement coverage, critical risks, and defect caps.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const PASSWORD = 'Passw0rd!';

test.describe('Quality Gate: Evaluation Engine & Thresholds', () => {
  let admin: APIRequestContext;
  let orgId: string;
  let projectId: string;

  async function configure(overrides: object) {
    const res = await admin.put(`projects/${projectId}/quality-gate/config`, {
      data: { requireFullCoverage: false, requireCriticalRiskCoverage: true, maxActiveCriticalDefects: 0, maxActiveHighDefects: 1, ...overrides },
    });
    expect(res.status()).toBe(200);
    return res.json();
  }

  test.beforeAll(async () => {
    const anon = await request.newContext({ baseURL: API });
    const regRes = await anon.post('auth/register', {
      data: {
        email: `qg-eval-${runId}@example.com`,
        password: PASSWORD,
        firstName: 'QG',
        lastName: 'Lead',
        organizationName: `QG Org ${runId}`,
      },
    });
    expect(regRes.status()).toBe(201);
    const body = await regRes.json();
    orgId = body.user.organizationId;
    admin = await request.newContext({
      baseURL: API,
      extraHTTPHeaders: { Authorization: `Bearer ${body.token}` },
    });

    const pRes = await admin.post('projects', { data: { name: 'QG Eval Project' } });
    expect(pRes.status()).toBe(201);
    projectId = (await pRes.json()).id;
  });

  test.afterAll(async () => {
    if (orgId) {
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    await prisma.$disconnect();
  });

  test('configures quality gate policy and evaluates initial state', async () => {
    // 1. Update config
    const config = await configure({ requireFullCoverage: true });
    expect(config.requireFullCoverage).toBe(true);
    expect(config.maxActiveHighDefects).toBe(1);

    // 2. Full coverage is enforced but there are no requirements: unknown coverage must not pass.
    const enforced = await admin.get(`projects/${projectId}/quality-gate/evaluate`);
    expect(enforced.status()).toBe(200);
    const enforcedData = await enforced.json();
    expect(enforcedData.status).toBe('NO_GO');
    expect(enforcedData.metrics.failedCriteria).toEqual(['fullCoverage']);
    expect(enforcedData.blockingReasons).toHaveLength(1);

    // 3. The same empty project without that requirement -> GO, nothing blocks
    await configure({ requireFullCoverage: false });
    const relaxed = await admin.get(`projects/${projectId}/quality-gate/evaluate`);
    expect(relaxed.status()).toBe(200);
    const relaxedData = await relaxed.json();
    expect(relaxedData.status).toBe('GO');
    expect(relaxedData.blockingReasons).toHaveLength(0);
  });

  test('blocks release when active high defects exceed policy threshold', async () => {
    // Inject 2 HIGH defects (threshold is max 1)
    await configure({ maxActiveHighDefects: 1 });
    for (let i = 1; i <= 2; i++) {
      const defRes = await admin.post(`projects/${projectId}/defects`, {
        data: {
          bugId: `BUG-QG-HIGH-${i}`,
          title: `High Defect ${i}`,
          description: 'Blocks gate',
          severity: 'HIGH',
          status: 'OPEN',
        },
      });
      expect(defRes.status()).toBe(201);
    }

    // Re-evaluate -> must be NO_GO
    const evalRes = await admin.get(`projects/${projectId}/quality-gate/evaluate`);
    expect(evalRes.status()).toBe(200);
    const evalData = await evalRes.json();
    expect(evalData.status).toBe('NO_GO');
    expect(evalData.metrics.failedCriteria).toEqual(['highDefects']);
    expect(evalData.blockingReasons.some((r: string) => /2 active high defect/i.test(r))).toBe(true);
  });
});
