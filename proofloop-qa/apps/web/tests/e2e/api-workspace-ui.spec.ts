import type http from 'node:http';
import { test, expect, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { closeServer, create, createApiWorkspace, type ApiWorkspace } from './helpers/api-workspace';
import { startTarget, TARGET } from './helpers/target-server';

/** Module 6 UI: edit, duplicate, reorder, delete, history, collection runs, vault, OpenAPI import. */
test.describe.configure({ mode: 'serial' });

let ws: ApiWorkspace;
let target: http.Server;
let collectionId: string;

const nav = (page: Page) => page.getByRole('navigation', { name: 'API requests' });
const openRequest = async (page: Page, name: string) => {
  await page.goto(`/api-collections/${collectionId}`);
  await nav(page).getByRole('button', { name: new RegExp(name) }).click();
};

test.beforeAll(async () => {
  target = await startTarget();
  ws = await createApiWorkspace('api-ui2');
  await create(ws.admin, `projects/${ws.projectId}/environments`, { name: 'QA', baseUrl: TARGET });
  collectionId = (await create(ws.admin, `projects/${ws.projectId}/api-collections`, { name: 'Workspace' })).id;
  const add = (data: object) => create(ws.admin, `api-collections/${collectionId}/requests`, { method: 'GET', ...data });
  await add({ name: 'Alpha', endpoint: '{{baseUrl}}/json', headers: { 'X-API-Key': 'raw-key' }, assertions: [{ type: 'status', operator: 'equals', value: 200 }] });
  await add({ name: 'Beta', endpoint: '{{baseUrl}}/json', assertions: [{ type: 'status', operator: 'equals', value: 500 }] });
});

test.afterAll(async () => {
  await closeServer(target);
  await ws?.dispose();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/login');
  await page.evaluate((token) => localStorage.setItem('proofloop-auth-token', token), ws.adminToken);
});

test('rawCredential_showsWarning_untilReplacedByAReference_editKeepsOtherFields', async ({ page }) => {
  await openRequest(page, 'Alpha');
  const warning = page.getByRole('note', { name: 'Credential warning' });
  await expect(warning).toContainText('Header X-API-Key contains a credential in plain text');
  await expect(warning).not.toContainText('raw-key');

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('form', { name: 'Edit API request' });
  await expect(form.getByLabel('Request Name')).toHaveValue('Alpha');
  await form.getByRole('tab', { name: 'Headers' }).click();
  await form.getByLabel('Header 1 value').fill('{{API_KEY}}');
  await form.getByRole('tab', { name: 'Assertions' }).click();
  await form.getByRole('button', { name: '+ Add Assertion' }).click();
  await form.getByLabel('Assertion 2 type').selectOption('body');
  await form.getByLabel('Assertion 2 JSONPath').fill('$');
  await form.getByLabel('Assertion 2 operator').selectOption('matches_schema');
  await form.getByLabel('Assertion 2 JSON Schema').fill('not json');
  await form.getByRole('button', { name: 'Save Request' }).click();
  await expect(form.getByText('Assertion 2: JSON Schema must be a JSON object')).toBeVisible();
  await form.getByLabel('Assertion 2 JSON Schema').fill('{"type":"object","required":["id"]}');
  await form.getByRole('button', { name: 'Save Request' }).click();

  await expect(form).toBeHidden();
  await expect(warning).toHaveCount(0);
  const saved = await prisma.apiRequest.findFirstOrThrow({ where: { collectionId, name: 'Alpha' } });
  expect(saved).toMatchObject({ endpoint: '{{baseUrl}}/json', headers: { 'X-API-Key': '{{API_KEY}}' }, sequenceNumber: 1 });
  expect(saved.assertions).toEqual([
    { type: 'status', operator: 'equals', value: 200, dataType: 'number' },
    { type: 'body', path: '$', operator: 'matches_schema', schema: { type: 'object', required: ['id'] } },
  ]);
});

test('vault_addRotateDeleteSecret_andEnvironmentEdit_fromTheCollectionPage', async ({ page }) => {
  await page.goto(`/api-collections/${collectionId}`);
  await page.getByRole('button', { name: 'Environments' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manage Environments' });
  await dialog.getByRole('button', { name: /Variables Vault/ }).click();
  await dialog.getByLabel('Variable Key').fill('API_KEY');
  await dialog.getByLabel('Variable Value').fill('first-value');
  await dialog.getByLabel('Secret (masked in API responses)').check();
  await dialog.getByRole('button', { name: 'Add Variable' }).click();
  await expect(dialog.getByText('********')).toBeVisible();
  const variable = await prisma.environmentVariable.findFirstOrThrow({ where: { key: 'API_KEY', environment: { projectId: ws.projectId } } });

  await dialog.getByRole('button', { name: 'Edit API_KEY' }).click();
  await dialog.getByLabel('New value for API_KEY').fill('second-value');
  await dialog.getByRole('button', { name: 'Save value' }).click();
  await expect(dialog.getByRole('button', { name: 'Edit API_KEY' })).toBeVisible();
  const rotated = await prisma.environmentVariable.findUniqueOrThrow({ where: { id: variable.id } });
  expect(rotated.value).not.toBe(variable.value);
  expect(rotated.value).toMatch(/^enc:v1:/);

  await dialog.getByRole('button', { name: 'Edit QA' }).click();
  await dialog.getByLabel('Base URL', { exact: true }).fill('https://elsewhere.example');
  await dialog.getByRole('button', { name: 'Save environment' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Secret variables are bound to the current base URL host');
  await dialog.getByRole('form', { name: 'Edit QA' }).getByRole('button', { name: 'Cancel' }).click();

  await dialog.getByLabel('Variable Key').fill('temp_value');
  await dialog.getByLabel('Variable Value').fill('1');
  await dialog.getByRole('button', { name: 'Add Variable' }).click();
  await dialog.getByRole('button', { name: 'Delete temp_value' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete variable temp_value?' });
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(dialog).toBeVisible(); // Escape closed only the confirmation
  await dialog.getByRole('button', { name: 'Delete temp_value' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.getByText('temp_value')).toHaveCount(0);
});

test('requestRun_showsAssertionResultsAndHeaders_andHistoryReopensIt', async ({ page }) => {
  await openRequest(page, 'Alpha');
  const history = page.getByRole('region', { name: 'Execution history' });
  await expect(history).toContainText('This request has not been run yet.');
  await page.getByRole('button', { name: 'Run Request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Run: Alpha' });
  await dialog.getByLabel('Environment').selectOption({ label: `QA (${TARGET})` });
  await dialog.getByRole('button', { name: 'Send Request' }).click();

  const output = page.getByRole('region', { name: 'Response Output' });
  await expect(output.getByRole('region', { name: 'Assertion results' })).toContainText('Assertions: 2 of 2 passed');
  await output.getByText('Response headers').click();
  await expect(output).toContainText('abc-123');
  await expect(history.getByRole('listitem')).toHaveCount(1);

  await openRequest(page, 'Alpha');
  await expect(output).toHaveCount(0);
  await history.getByRole('button', { name: /PASSED/ }).click();
  await expect(output.getByLabel('Response body')).toContainText('"name": "Ada"');
});

test('duplicateReorderDelete_requests', async ({ page }) => {
  await openRequest(page, 'Beta');
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { name: 'Beta (copy)', level: 2 })).toBeVisible();

  await page.getByRole('button', { name: 'Change order' }).click();
  await page.getByRole('button', { name: 'Move Beta (copy) up' }).click();
  await page.getByRole('button', { name: 'Move Beta (copy) up' }).click();
  await expect(page.getByRole('button', { name: 'Move Beta (copy) up' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save order' }).click();
  await expect(nav(page).getByRole('listitem')).toHaveText([/Beta \(copy\)/, /Alpha/, /Beta/]);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Delete request Beta (copy)?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(nav(page).getByRole('listitem')).toHaveText([/Alpha/, /Beta/]);
  await page.reload();
  await expect(nav(page).getByRole('listitem')).toHaveText([/Alpha/, /Beta/]);
});

test('collectionRun_showsProgressResultAndHistory', async ({ page }) => {
  await page.goto(`/api-collections/${collectionId}`);
  await page.getByRole('button', { name: 'Run collection' }).click();
  const start = page.getByRole('dialog', { name: 'Run collection' });
  await expect(start).toContainText('Sends 2 requests in order');
  await start.getByLabel('Environment').selectOption({ label: 'QA' });
  await start.getByRole('button', { name: 'Start run' }).click();

  const result = page.getByRole('dialog', { name: 'Collection run' });
  await expect(result.getByRole('status')).toContainText('FAILED');
  await expect(result.getByRole('status')).toContainText('1 passed, 1 failed');
  await expect(result.getByRole('list', { name: 'Run results' })).toContainText("expected equals '500' (number) but got '200'");
  await result.getByRole('button', { name: 'All runs' }).click();
  await expect(page.getByRole('list', { name: 'Collection runs' }).getByRole('listitem')).toHaveCount(1);
});

test('importOpenApi_validationPreviewSelectionAndResult', async ({ page }) => {
  const operation = { responses: { 200: { description: 'ok' } } };
  const document = { openapi: '3.1.0', info: { title: 'Orders' }, paths: { '/orders': { get: operation, post: operation }, '/orders/{id}': { get: operation } } };
  await page.goto(`/projects/${ws.projectId}/api-collections`);
  await page.getByRole('button', { name: 'Import OpenAPI' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import OpenAPI' });
  const source = dialog.getByLabel(/OpenAPI document/);

  await source.fill('openapi: 3.0.0');
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog.getByRole('alert')).toContainText('YAML is not supported');
  await source.fill(JSON.stringify(document));
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog.getByLabel('Collection Name')).toHaveValue('Orders');
  await expect(dialog).toContainText('Operations (3 of 3 selected)');
  await dialog.getByRole('checkbox', { name: /POST/ }).uncheck();
  await dialog.getByRole('button', { name: 'Import 2 requests' }).click();

  await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible();
  await expect(nav(page).getByRole('listitem')).toHaveCount(2);
});

test('editAndDeleteCollection', async ({ page }) => {
  const { id } = await create(ws.admin, `projects/${ws.projectId}/api-collections`, { name: 'Short lived' });
  await page.goto(`/api-collections/${id}`);
  await page.getByRole('button', { name: 'Edit collection' }).click();
  const form = page.getByRole('dialog', { name: 'Edit API Collection' });
  await form.getByLabel('Collection Name').fill('Workspace');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form.getByRole('alert')).toContainText('already exists');
  await form.getByLabel('Collection Name').fill('Renamed');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Renamed', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Delete collection' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${ws.projectId}/api-collections$`));
  expect(await prisma.apiCollection.count({ where: { id } })).toBe(0);
});

test('phoneWidth_workspaceAndDialogs_haveNoHorizontalScroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRequest(page, 'Alpha');
  await expect(page.getByRole('region', { name: 'Execution history' }).getByRole('listitem').first()).toBeVisible();
  const overflow = await page.getByRole('main').evaluate((m) => m.scrollWidth - m.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Run history' }).click();
  const box = await page.getByRole('dialog', { name: 'Run history' }).boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});

test('viewer_readsHistoryAndRuns_butHasNoWriteControls', async ({ page }) => {
  await prisma.user.update({ where: { id: ws.adminId }, data: { role: 'VIEWER' } });
  await openRequest(page, 'Alpha');
  await expect(page.getByRole('region', { name: 'Execution history' }).getByRole('listitem').first()).toBeVisible();
  for (const name of ['Edit', 'Duplicate', 'Delete', 'Run collection', 'Environments', 'Edit collection', 'Delete collection', 'Change order']) {
    await expect(page.getByRole('button', { name, exact: true }), name).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Run history' }).click();
  await page.getByRole('list', { name: 'Collection runs' }).getByRole('button').first().click();
  await expect(page.getByRole('dialog', { name: 'Collection run' })).toContainText('details redacted for VIEWER');
});
