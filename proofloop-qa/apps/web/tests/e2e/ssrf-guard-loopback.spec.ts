import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/**
 * SSRF Guard & Private Network Prevention Tests
 * Tests rejection of private IP addresses, cloud metadata endpoints, and non-http(s) protocols.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const PASSWORD = 'Passw0rd!';

test.describe('SSRF Guard: Private Network Prevention', () => {
  let admin: APIRequestContext;
  let orgId: string;
  let projectId: string;
  let collectionId: string;

  test.beforeAll(async () => {
    const anon = await request.newContext({ baseURL: API });
    const regRes = await anon.post('auth/register', {
      data: {
        email: `ssrf-test-${runId}@example.com`,
        password: PASSWORD,
        firstName: 'SSRF',
        lastName: 'Guard',
        organizationName: `SSRF Test Org ${runId}`,
      },
    });
    expect(regRes.status()).toBe(201);
    const body = await regRes.json();
    orgId = body.user.organizationId;
    admin = await request.newContext({
      baseURL: API,
      extraHTTPHeaders: { Authorization: `Bearer ${body.token}` },
    });

    const pRes = await admin.post('projects', { data: { name: 'SSRF Audit Project' } });
    expect(pRes.status()).toBe(201);
    projectId = (await pRes.json()).id;

    const cRes = await admin.post(`projects/${projectId}/api-collections`, {
      data: { name: 'SSRF Tests' },
    });
    expect(cRes.status()).toBe(201);
    collectionId = (await cRes.json()).id;
  });

  test.afterAll(async () => {
    if (orgId) {
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    await prisma.$disconnect();
  });

  // Blocked addresses answer 403; an unsupported scheme is an invalid endpoint (400).
  const forbiddenEndpoints = [
    { target: 'http://127.0.0.1:8080/admin', status: 403, error: /^SSRF Blocked/ },
    { target: 'http://localhost:3000/secret', status: 403, error: /^SSRF Blocked/ },
    { target: 'http://169.254.169.254/latest/meta-data/', status: 403, error: /^SSRF Blocked/ },
    { target: 'http://10.0.0.1:9000/internal', status: 403, error: /^SSRF Blocked/ },
    { target: 'http://172.16.0.1:8080/metrics', status: 403, error: /^SSRF Blocked/ },
    { target: 'http://192.168.1.1/setup', status: 403, error: /^SSRF Blocked/ },
    { target: 'file:///etc/passwd', status: 400, error: /must use http or https/ },
  ];

  for (const { target, status, error } of forbiddenEndpoints) {
    test(`rejects execution to forbidden endpoint: ${target}`, async () => {
      // Arrange: endpoints may contain {{variables}}, so they are checked when executed, not when saved.
      const createRes = await admin.post(`api-collections/${collectionId}/requests`, {
        data: { name: `SSRF Probe - ${target}`, method: 'GET', endpoint: target },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const { id } = await createRes.json();

      // Act
      const execRes = await admin.post(`api-requests/${id}/execute`);

      // Assert
      expect(execRes.status()).toBe(status);
      expect((await execRes.json()).error).toMatch(error);
      expect(await prisma.apiExecution.count({ where: { requestId: id } })).toBe(0);
    });
  }
});
