import type http from 'node:http';
import { test, expect } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { closeServer, create, createApiWorkspace, type ApiWorkspace } from './helpers/api-workspace';
import { startTarget, TARGET } from './helpers/target-server';

/** Collections and requests: edit, delete, duplicate, reorder, execution history, audit trail. */
test.describe.configure({ mode: 'serial' });

const UNKNOWN = '00000000-0000-0000-0000-000000000000';
let ws: ApiWorkspace;
let target: http.Server;
let collectionId: string;

interface StoredRequest {
  id: string;
  name: string;
  sequenceNumber: number;
}
const newCollection = (name: string) => create(ws.admin, `projects/${ws.projectId}/api-collections`, { name });
const newRequest = (name: string, extra: object = {}, collection = collectionId) =>
  create<StoredRequest>(ws.admin, `api-collections/${collection}/requests`, { name, method: 'GET', endpoint: `${TARGET}/json`, ...extra });
const names = async (collection: string) =>
  ((await (await ws.admin.get(`api-collections/${collection}/requests`)).json()) as StoredRequest[]).map((r) => [r.sequenceNumber, r.name]);

test.beforeAll(async () => {
  target = await startTarget();
  ws = await createApiWorkspace('api-manage');
  collectionId = (await newCollection('Main')).id;
});

test.afterAll(async () => {
  await closeServer(target);
  await ws?.dispose();
});

test('updateCollection_validAndInvalidInput_isAppliedOrRejected', async () => {
  await newCollection('Taken');

  const renamed = await ws.engineer.patch(`api-collections/${collectionId}`, { data: { name: ' Renamed ' } });
  const blank = await ws.admin.patch(`api-collections/${collectionId}`, { data: { name: ' ' } });
  const duplicate = await ws.admin.patch(`api-collections/${collectionId}`, { data: { name: 'Taken' } });

  expect(renamed.status()).toBe(200);
  expect(await renamed.json()).toMatchObject({ id: collectionId, name: 'Renamed' });
  expect(blank.status()).toBe(400);
  expect(duplicate.status()).toBe(409);
});

test('updateRequest_replacesEveryField_andKeepsThePosition', async () => {
  const request = await newRequest('Before', { headers: { 'X-A': '1' }, body: { a: 1 } });

  const response = await ws.engineer.put(`api-requests/${request.id}`, {
    data: { name: 'After', method: 'POST', endpoint: '{{baseUrl}}/x', body: 0 },
  });
  const invalid = await ws.admin.put(`api-requests/${request.id}`, { data: { name: 'After', method: 'FETCH', endpoint: '/x' } });

  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    name: 'After',
    method: 'POST',
    headers: {},
    body: 0,
    auth: { type: 'none' },
    sequenceNumber: request.sequenceNumber,
    warnings: [],
  });
  expect(invalid.status()).toBe(400);
});

test('duplicateRequest_appendsACopyWithTheSameContent', async () => {
  const source = await newRequest('Source', { headers: { 'X-A': '1' }, body: false, assertions: [{ type: 'status', operator: 'equals', value: 200 }] });

  const response = await ws.engineer.post(`api-requests/${source.id}/duplicate`);

  expect(response.status()).toBe(201);
  const copy = await response.json();
  expect(copy).toMatchObject({ name: 'Source (copy)', headers: { 'X-A': '1' }, body: false, sequenceNumber: source.sequenceNumber + 1 });
  expect(copy.assertions).toHaveLength(1);
});

test('reorderRequests_permutation_isStoredAs1ToN_evenWithGaps', async () => {
  const id = (await newCollection('Order')).id;
  const [a, b, c, d] = [await newRequest('A', {}, id), await newRequest('B', {}, id), await newRequest('C', {}, id), await newRequest('D', {}, id)];
  expect((await ws.admin.delete(`api-requests/${b.id}`)).status()).toBe(204);

  const response = await ws.engineer.put(`api-collections/${id}/requests/order`, { data: { requestIds: [d.id, a.id, c.id] } });

  expect(response.status()).toBe(204);
  expect(await names(id)).toEqual([[1, 'D'], [2, 'A'], [3, 'C']]);
});

test('reorderRequests_incompleteDuplicateOrForeignIds_changeNothing', async () => {
  const id = (await newCollection('Order guard')).id;
  const [a, b] = [await newRequest('A', {}, id), await newRequest('B', {}, id)];
  const foreign = await newRequest('Foreign');
  const order = (requestIds: string[]) => ws.admin.put(`api-collections/${id}/requests/order`, { data: { requestIds } });

  expect((await order([b.id])).status()).toBe(409);
  expect((await order([b.id, foreign.id])).status()).toBe(409);
  expect((await order([b.id, b.id])).status()).toBe(400);
  expect((await order([])).status()).toBe(400);
  expect(await names(id)).toEqual([[1, 'A'], [2, 'B']]);
  expect(a.id).not.toBe(b.id);
});

test('reorderRequests_concurrentWithCreatesAndReorders_neverFailsOrCollides', async () => {
  const id = (await newCollection('Order race')).id;
  const ids = [(await newRequest('A', {}, id)).id, (await newRequest('B', {}, id)).id, (await newRequest('C', {}, id)).id];
  const order = (requestIds: string[]) => ws.admin.put(`api-collections/${id}/requests/order`, { data: { requestIds } });

  const statuses = (
    await Promise.all([
      order([...ids].reverse()),
      ws.admin.post(`api-collections/${id}/requests`, { data: { name: 'D', method: 'GET', endpoint: '/d' } }),
      order(ids),
      ws.admin.post(`api-collections/${id}/requests`, { data: { name: 'E', method: 'GET', endpoint: '/e' } }),
    ])
  ).map((r) => r.status());

  // A reorder that runs after a create no longer lists every request: 409, never 500.
  expect([204, 409]).toContain(statuses[0]);
  expect([204, 409]).toContain(statuses[2]);
  expect([statuses[1], statuses[3]]).toEqual([201, 201]);
  expect((await names(id)).map(([n]) => n)).toEqual([1, 2, 3, 4, 5]);
});

test('executionHistory_isPagedNewestFirst_withoutResponseContent', async () => {
  const request = await newRequest('History');
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) ids.push((await (await ws.admin.post(`api-requests/${request.id}/execute`)).json()).id);

  const first = await ws.viewer.get(`api-requests/${request.id}/executions?limit=2`);
  const second = await ws.viewer.get(`api-requests/${request.id}/executions?limit=2&offset=2`);
  const invalid = await ws.viewer.get(`api-requests/${request.id}/executions?limit=1000`);

  expect(first.headers()['x-total-count']).toBe('3');
  const page = await first.json();
  expect(page.map((e: { id: string }) => e.id)).toEqual([ids[2], ids[1]]);
  expect(page[0]).not.toHaveProperty('responseBody');
  expect((await second.json()).map((e: { id: string }) => e.id)).toEqual([ids[0]]);
  expect(invalid.status()).toBe(400);
});

test('execution_storesEveryAssertionResult_andResponseHeaders', async () => {
  const request = await newRequest('Results', {
    assertions: [
      { type: 'status', operator: 'equals', value: 200 },
      { type: 'body', path: '$.user.name', operator: 'equals', value: 'Bob' },
      { type: 'body', operator: 'matches_schema', schema: { type: 'object', required: ['id'], properties: { id: { type: 'integer' }, items: { type: 'array', items: { type: 'object' } } } } },
      { type: 'body', operator: 'matches_schema', schema: { properties: { count: { type: 'string' } } } },
    ],
  });

  const execution = await (await ws.admin.post(`api-requests/${request.id}/execute`)).json();
  const asViewer = await (await ws.viewer.get(`api-executions/${execution.id}`)).json();

  expect(execution.status).toBe('FAILED');
  expect(execution.assertionResults.map((r: { passed: boolean }) => r.passed)).toEqual([true, false, true, false]);
  expect(execution.assertionResults[3]).toMatchObject({ target: 'body $', actual: '$.count: expected string, got number' });
  expect(execution.responseHeaders).toMatchObject({ 'x-request-id': 'abc-123' });
  expect(asViewer.responseHeaders).toEqual({ _redacted: 'Response headers hidden for VIEWER role' });
  expect(asViewer.assertionResults.map((r: { actual: string }) => r.actual)).toEqual(Array(4).fill('********'));
});

test('schemaAssertion_unsupportedKeywordOrWrongTarget_isRejectedOnSave', async () => {
  const save = (assertion: object) =>
    ws.admin.post(`api-collections/${collectionId}/requests`, { data: { name: 'x', method: 'GET', endpoint: '/x', assertions: [assertion] } });

  const unsupported = await save({ type: 'body', operator: 'matches_schema', schema: { type: 'string', pattern: '^(a+)+$' } });

  expect(unsupported.status()).toBe(400);
  expect((await unsupported.json()).details.assertions[0]).toContain('"pattern" is not supported');
  expect((await save({ type: 'status', operator: 'matches_schema', schema: {} })).status()).toBe(400);
  expect((await save({ type: 'body', operator: 'matches_schema' })).status()).toBe(400);
});

test('rawCredentials_areSavedWithAWarning_referencesAreNot', async () => {
  const raw = await create<StoredRequest & { warnings: { field: string; message: string }[] }>(ws.admin, `api-collections/${collectionId}/requests`, {
    name: 'Raw',
    method: 'GET',
    endpoint: '/x',
    headers: { 'X-API-Key': 'raw-value-1' },
    auth: { type: 'bearer', token: 'raw-value-2' },
  });
  const reference = await newRequest('Ref', { auth: { type: 'bearer', token: '{{API_TOKEN}}' } });

  expect(raw.warnings.map((w) => w.field)).toEqual(['Auth token', 'Header X-API-Key']);
  expect(raw.warnings[0].message).toContain('{{VARIABLE}}');
  expect(JSON.stringify(raw.warnings)).not.toContain('raw-value');
  expect(reference).toMatchObject({ warnings: [] });
  const list = await (await ws.viewer.get(`api-collections/${collectionId}/requests`)).json();
  expect(list.every((r: object) => !('warnings' in r))).toBe(true);
});

test('writeEndpoints_viewerGets403_otherOrgAndUnknownGet404_anonymous401', async () => {
  const request = await newRequest('Guarded');
  const valid = { name: 'n', method: 'GET', endpoint: '/x' };
  const calls = (c: ApiWorkspace['admin'], requestId: string, collection: string) => [
    c.patch(`api-collections/${collection}`, { data: { name: 'Stolen' } }),
    c.delete(`api-collections/${collection}`),
    c.put(`api-requests/${requestId}`, { data: valid }),
    c.delete(`api-requests/${requestId}`),
    c.post(`api-requests/${requestId}/duplicate`),
    c.put(`api-collections/${collection}/requests/order`, { data: { requestIds: [requestId] } }),
  ];
  const statuses = async (...args: Parameters<typeof calls>) => (await Promise.all(calls(...args))).map((r) => r.status());

  expect(await statuses(ws.viewer, request.id, collectionId)).toEqual(Array(6).fill(403));
  expect(await statuses(ws.other, request.id, collectionId)).toEqual(Array(6).fill(404));
  expect(await statuses(ws.admin, UNKNOWN, UNKNOWN)).toEqual(Array(6).fill(404));
  expect(await statuses(ws.anon, request.id, collectionId)).toEqual(Array(6).fill(401));
  expect((await ws.other.get(`api-requests/${request.id}/executions`)).status()).toBe(404);
  expect(await prisma.apiRequest.count({ where: { id: request.id } })).toBe(1);
});

test('deleteCollection_needsLeadRole_andCascades', async () => {
  const id = (await newCollection('Disposable')).id;
  const request = await newRequest('Gone', {}, id);
  await ws.admin.post(`api-requests/${request.id}/execute`);

  const asEngineer = await ws.engineer.delete(`api-collections/${id}`);
  const asAdmin = await ws.admin.delete(`api-collections/${id}`);

  expect(asEngineer.status()).toBe(403);
  expect(asAdmin.status()).toBe(204);
  expect(await prisma.apiExecution.count({ where: { requestId: request.id } })).toBe(0);
});

test('auditTrail_recordsChanges_withoutRequestContent', async () => {
  const request = await newRequest('Audited', { auth: { type: 'bearer', token: 'audit-raw-token' } });
  await ws.admin.put(`api-requests/${request.id}`, { data: { name: 'Audited', method: 'GET', endpoint: '/x?api_key=audit-raw-key' } });
  await ws.admin.delete(`api-requests/${request.id}`);

  const entries = await prisma.auditLog.findMany({ where: { entityId: request.id }, orderBy: { createdAt: 'asc' } });

  expect(entries.map((e) => e.action)).toEqual(['api_request.created', 'api_request.updated', 'api_request.deleted']);
  expect(entries[1].details).toMatchObject({ changedFields: ['endpoint', 'auth'] });
  expect(JSON.stringify(entries)).not.toContain('audit-raw');
});
