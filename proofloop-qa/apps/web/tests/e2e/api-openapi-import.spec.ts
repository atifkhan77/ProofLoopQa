import { test, expect } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { createApiWorkspace, type ApiWorkspace } from './helpers/api-workspace';

/** OpenAPI 3 import: preview without side effects, import of selected operations, limits, access. */
test.describe.configure({ mode: 'serial' });

let ws: ApiWorkspace;
const path = (suffix = '') => `projects/${ws.projectId}/api-collections/import${suffix}`;

const document = {
  openapi: '3.0.3',
  info: { title: 'Pets', description: 'Pet store' },
  servers: [{ url: 'https://pets.example/v1' }],
  components: {
    schemas: { Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string', example: 'Rex' }, parent: { $ref: '#/components/schemas/Pet' } } } },
  },
  paths: {
    '/pets': {
      get: { summary: 'List pets', responses: { 200: { content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } } } } },
      post: { summary: 'Add pet', requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } }, responses: { 201: {} } },
    },
    '/pets/{id}': { delete: { responses: { 204: {} } } },
  },
};

test.beforeAll(async () => {
  ws = await createApiWorkspace('api-import');
});
test.afterAll(async () => {
  await ws?.dispose();
});

test('preview_describesTheResult_andStoresNothing', async () => {
  const response = await ws.engineer.post(path('/preview'), { data: { document } });

  expect(response.status(), await response.text()).toBe(200);
  const preview = await response.json();
  expect(preview).toMatchObject({ title: 'Pets', serverUrl: 'https://pets.example/v1', variables: ['id'], warnings: [] });
  expect(preview.operations.map((o: { key: string }) => o.key)).toEqual(['GET /pets', 'POST /pets', 'DELETE /pets/{id}']);
  expect(await prisma.apiCollection.count({ where: { projectId: ws.projectId } })).toBe(0);
});

test('import_selectedOperations_createsCollectionWithRequestsInOrder', async () => {
  const response = await ws.engineer.post(path(), { data: { document, name: ' Pets ', operations: ['POST /pets', 'GET /pets'] } });

  expect(response.status(), await response.text()).toBe(201);
  const collection = await response.json();
  expect(collection).toMatchObject({ name: 'Pets', description: 'Pet store', _count: { requests: 2 } });
  const requests = await (await ws.admin.get(`api-collections/${collection.id}/requests`)).json();
  expect(requests.map((r: { sequenceNumber: number; name: string }) => [r.sequenceNumber, r.name])).toEqual([[1, 'List pets'], [2, 'Add pet']]);
  expect(requests[1]).toMatchObject({ endpoint: '{{baseUrl}}/pets', body: { name: 'Rex' }, headers: { 'Content-Type': 'application/json' } });
  expect(requests[0].assertions.map((a: { operator: string }) => a.operator)).toEqual(['equals', 'matches_schema']);
});

test('import_duplicateNameOrUnknownOperation_storesNothing', async () => {
  const before = await prisma.apiCollection.count({ where: { projectId: ws.projectId } });

  const duplicate = await ws.admin.post(path(), { data: { document, name: 'Pets' } });
  const unknown = await ws.admin.post(path(), { data: { document, name: 'Other', operations: ['GET /nope'] } });
  const none = await ws.admin.post(path(), { data: { document, name: 'Other', operations: [] } });

  expect([duplicate.status(), unknown.status(), none.status()]).toEqual([409, 400, 400]);
  expect(await prisma.apiCollection.count({ where: { projectId: ws.projectId } })).toBe(before);
});

test('invalidDocuments_areRejectedWithAReason', async () => {
  const preview = (data: object) => ws.admin.post(path('/preview'), { data });

  const swagger = await preview({ document: { swagger: '2.0', paths: {} } });
  const text = await preview({ document: 'openapi: 3.0.0' });
  const oversized = await preview({ document: { ...document, 'x-pad': 'x'.repeat(1024 * 1024) } });

  expect(swagger.status()).toBe(400);
  expect((await swagger.json()).error).toContain('Swagger 2.0 is not supported');
  expect(text.status()).toBe(400);
  expect((await text.json()).details.document).toEqual(['The OpenAPI document must be a JSON object']);
  expect(oversized.status()).toBe(413);
});

test('import_viewer403_otherOrg404_anonymous401', async () => {
  const data = { document, name: 'X' };
  for (const suffix of ['', '/preview']) {
    expect((await ws.viewer.post(path(suffix), { data })).status()).toBe(403);
    expect((await ws.other.post(path(suffix), { data })).status()).toBe(404);
    expect((await ws.anon.post(path(suffix), { data })).status()).toBe(401);
  }
});
