import type http from 'node:http';
import { test, expect } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { closeServer, create, createApiWorkspace, listenOnTarget, type ApiWorkspace } from './helpers/api-workspace';
import { TARGET } from './helpers/target-server';

/** API-51: secrets encrypted at rest, rotation and deletion, environment edit/delete, masking of echoed secrets. */
test.describe.configure({ mode: 'serial' });

const SECRET = 'vault secret/value-1';
let ws: ApiWorkspace;
let server: http.Server;
let received: http.IncomingHttpHeaders;
let environmentId: string;
let collectionId: string;
let tokenId: string;

interface Variable {
  id: string;
  value: string;
}
const storedValue = async (id: string) => (await prisma.environmentVariable.findUniqueOrThrow({ where: { id } })).value;
const variables = () => `environments/${environmentId}/variables`;

async function execute(data: object) {
  const request = await create(ws.admin, `api-collections/${collectionId}/requests`, { name: 'r', method: 'GET', endpoint: '{{baseUrl}}/echo', ...data });
  const response = await ws.admin.post(`api-requests/${request.id}/execute`, { data: { environmentId } });
  return { status: response.status(), body: await response.json() };
}

test.beforeAll(async () => {
  server = await listenOnTarget((req, res) => {
    received = req.headers;
    if (req.url === '/nul') return void res.writeHead(200, { 'content-type': 'text/plain' }).end('bin\u0000ary');
    const token = req.headers['x-token'] ?? '';
    res.writeHead(200, { 'content-type': 'application/json', 'x-echo': token, 'set-cookie': 'sid=cookie-value' });
    res.end(JSON.stringify({ headers: req.headers, text: `you sent ${String(token)}`, encoded: encodeURIComponent(String(token)), [String(token) || 'none']: 1 }));
  });
  ws = await createApiWorkspace('api-vault');
  environmentId = (await create(ws.admin, `projects/${ws.projectId}/environments`, { name: 'QA', baseUrl: TARGET })).id;
  collectionId = (await create(ws.admin, `projects/${ws.projectId}/api-collections`, { name: 'Vault' })).id;
});

test.afterAll(async () => {
  await closeServer(server);
  await ws?.dispose();
});

test('createSecret_databaseHoldsCiphertext_plainVariableStaysReadable', async () => {
  const secret = await create<Variable>(ws.engineer, variables(), { key: 'TOKEN', value: SECRET, isSecret: true });
  const plain = await create<Variable>(ws.engineer, variables(), { key: 'USER_ID', value: '42' });
  tokenId = secret.id;

  const stored = await storedValue(secret.id);
  expect(stored).toMatch(/^enc:v1:/);
  expect(stored).not.toContain(SECRET);
  expect(stored).not.toContain(Buffer.from(SECRET).toString('base64'));
  expect(await storedValue(plain.id)).toBe('42');
  expect(secret.value).toBe('********');
});

test('execution_decryptsTheSecretForTheTarget_andMasksEveryEcho', async () => {
  const { status, body } = await execute({
    headers: { 'X-Token': '{{TOKEN}}' },
    assertions: [{ type: 'body', path: '$.text', operator: 'contains', value: 'vault secret' }],
  });

  expect(status).toBe(201);
  expect(received['x-token']).toBe(SECRET); // the target got the real value
  const stored = JSON.stringify(await prisma.apiExecution.findUniqueOrThrow({ where: { id: body.id } }));
  for (const text of [JSON.stringify(body), stored]) {
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(encodeURIComponent(SECRET));
    expect(text).not.toContain('cookie-value');
  }
  expect(body.responseBody.text).toBe('you sent ********');
  expect(body.responseHeaders).toMatchObject({ 'x-echo': '********', 'set-cookie': '********' });
  // Rules see the masked response: pass/fail must not confirm guesses about a secret.
  expect(body.status).toBe('FAILED');
});

test('basicAuthWithSecret_base64FormIsMasked', async () => {
  const { body } = await execute({ auth: { type: 'basic', username: 'ada', password: '{{TOKEN}}' } });

  const credentials = Buffer.from(`ada:${SECRET}`).toString('base64');
  expect(received.authorization).toBe(`Basic ${credentials}`);
  expect(JSON.stringify(body)).not.toContain(credentials);
});

test('secretReturnedByALaterRequest_isMaskedToo', async () => {
  // The second request does not use the secret; the server returns it anyway.
  const { body } = await execute({ headers: { 'X-Token': SECRET } });
  expect(body.responseBody.text).toBe('you sent ********');
});

test('legacyPlaintextSecret_stillRuns_andIsEncryptedOnRotation', async () => {
  await prisma.environmentVariable.update({ where: { id: tokenId }, data: { value: 'legacy-plaintext' } });

  const legacy = await execute({ headers: { 'X-Token': '{{TOKEN}}' } });
  expect(legacy.status).toBe(201);
  expect(received['x-token']).toBe('legacy-plaintext');

  const rotated = await ws.engineer.patch(`${variables()}/${tokenId}`, { data: { value: 'rotated-value' } });
  expect(rotated.status()).toBe(200);
  expect(await rotated.json()).toMatchObject({ key: 'TOKEN', value: '********', isSecret: true });
  expect(await storedValue(tokenId)).toMatch(/^enc:v1:/);
  await execute({ headers: { 'X-Token': '{{TOKEN}}' } });
  expect(received['x-token']).toBe('rotated-value');
});

test('undecryptableSecret_reportsWhichVariable_insteadOf500', async () => {
  const valid = await storedValue(tokenId);
  await prisma.environmentVariable.update({ where: { id: tokenId }, data: { value: `enc:v1:${Buffer.alloc(40).toString('base64')}` } });

  const { status, body } = await execute({ headers: { 'X-Token': '{{TOKEN}}' } });

  expect(status).toBe(400);
  expect(body.error).toBe('Secret variable {{TOKEN}} cannot be decrypted. Set its value again.');
  await prisma.environmentVariable.update({ where: { id: tokenId }, data: { value: valid } });
});

test('secretFlag_cannotBeRemovedWithoutANewValue_andAddingItEncrypts', async () => {
  const path = `${variables()}/${tokenId}`;
  const reveal = await ws.admin.patch(path, { data: { isSecret: false } });
  expect(reveal.status()).toBe(400);
  expect(JSON.stringify(await reveal.json())).not.toContain('rotated-value');

  const plain = await create<Variable>(ws.admin, variables(), { key: 'LATER', value: 'becomes-secret' });
  const hidden = await ws.admin.patch(`${variables()}/${plain.id}`, { data: { isSecret: true } });
  expect((await hidden.json()).value).toBe('********');
  expect(await storedValue(plain.id)).toMatch(/^enc:v1:/);
});

test('variableUpdate_validatesKey_andRejectsDuplicates', async () => {
  const path = `${variables()}/${tokenId}`;
  expect((await ws.admin.patch(path, { data: { key: 'baseUrl' } })).status()).toBe(400);
  expect((await ws.admin.patch(path, { data: { value: '' } })).status()).toBe(400);
  expect((await ws.admin.patch(path, { data: { key: 'USER_ID' } })).status()).toBe(409);
});

test('changingTheBaseUrlHost_withSecrets_isRefused_soSecretsCannotBeRedirected', async () => {
  const path = `environments/${environmentId}`;
  for (const baseUrl of ['https://evil.example', '']) {
    const response = await ws.engineer.patch(path, { data: { baseUrl } });
    expect(response.status(), baseUrl).toBe(409);
  }
  const samePlace = await ws.engineer.patch(path, { data: { name: 'qa two', baseUrl: `${TARGET}/v2` } });
  expect(samePlace.status()).toBe(200);
  const environment = await samePlace.json();
  expect(environment).toMatchObject({ name: 'QA TWO', baseUrl: `${TARGET}/v2` });
  expect(environment).not.toHaveProperty('dbConnectionString');
});

test('responseWithNulCharacter_isStored_insteadOf500', async () => {
  const { status, body } = await execute({ endpoint: `${TARGET}/nul` });
  expect(status).toBe(201);
  expect(body.responseBody).toBe('bin\uFFFDary');
});

test('vaultEndpoints_viewerGets403_otherOrg404', async () => {
  const variable = `${variables()}/${tokenId}`;
  const environment = `environments/${environmentId}`;
  const calls = (c: ApiWorkspace['admin']) => [
    c.patch(variable, { data: { value: 'x' } }),
    c.delete(variable),
    c.patch(environment, { data: { name: 'X' } }),
    c.delete(environment),
  ];
  const statuses = async (c: ApiWorkspace['admin']) => (await Promise.all(calls(c))).map((r) => r.status());

  expect(await statuses(ws.viewer)).toEqual([403, 403, 403, 403]);
  expect(await statuses(ws.other)).toEqual([404, 404, 404, 404]);
  expect((await ws.engineer.delete(environment)).status()).toBe(403); // removes the whole vault: leads only
});

test('deleteVariable_thenEnvironment_keepsExecutions_andAuditHasNoValues', async () => {
  expect((await ws.engineer.delete(`${variables()}/${tokenId}`)).status()).toBe(204);
  const { status, body } = await execute({ headers: { 'X-Token': '{{TOKEN}}' } });
  expect(status).toBe(400);
  expect(body.error).toContain('Unresolved variables: {{TOKEN}}');

  const executions = await prisma.apiExecution.count({ where: { environmentId } });
  expect((await ws.admin.delete(`environments/${environmentId}`)).status()).toBe(204);
  expect(await prisma.environmentVariable.count({ where: { environmentId } })).toBe(0);
  expect(await prisma.apiExecution.count({ where: { request: { collectionId }, environmentId: null } })).toBe(executions);

  const audit = await prisma.auditLog.findMany({ where: { organizationId: ws.organizationId, action: { startsWith: 'environment' } } });
  expect(new Set(audit.map((e) => e.action))).toEqual(
    new Set(['environment.created', 'environment.updated', 'environment.deleted', 'environment_variable.created', 'environment_variable.updated', 'environment_variable.deleted']),
  );
  for (const value of [SECRET, 'rotated-value', 'becomes-secret']) expect(JSON.stringify(audit)).not.toContain(value);
});
