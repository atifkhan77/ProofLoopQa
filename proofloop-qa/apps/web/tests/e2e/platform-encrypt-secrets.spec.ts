import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test, expect } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { decryptSecret, VAULT_CONTEXT } from '@proofloop/shared';

/** packages/prisma/scripts/encrypt-secrets.cjs against real rows. It writes, so it never runs on the development database. */

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../packages/prisma/scripts/encrypt-secrets.cjs');
const ORG = `E2E Encrypt ${Date.now()}`;
const PLAIN = { variable: 'plain-variable-value', connection: 'postgresql://u:plain-db-password@db.example.com/x', token: 'plain-jira-token', webhook: 'https://hooks.slack.com/services/plain' };

test.skip(!/\/proofloop_e2e_\d+(\?|$)/.test(process.env.DATABASE_URL ?? ''), 'needs the isolated stack: node scripts/e2e.mjs platform-encrypt-secrets');
test.describe.configure({ mode: 'serial' });

let projectId: string;

const runScript = (...args: string[]) => promisify(execFile)(process.execPath, [SCRIPT, ...args], { env: process.env });

async function readStored() {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    include: { environments: { include: { variables: { orderBy: { key: 'asc' } } } }, integrations: { orderBy: { type: 'asc' } } },
  });
  const [environment] = project.environments;
  const [jira, slack] = project.integrations;
  return { open: environment.variables[0].value, variable: environment.variables[1].value, connection: environment.dbConnectionString, token: jira.jiraApiToken, webhook: slack.webhookUrl };
}

test.beforeAll(async () => {
  const project = await prisma.project.create({
    data: {
      name: 'Legacy',
      organization: { create: { name: ORG } },
      environments: {
        create: {
          name: 'QA', dbConnectionString: PLAIN.connection,
          variables: { create: [{ key: 'A_OPEN', value: 'not-a-secret' }, { key: 'B_SECRET', value: PLAIN.variable, isSecret: true }] },
        },
      },
      integrations: { create: [{ type: 'JIRA', jiraApiToken: PLAIN.token }, { type: 'SLACK', webhookUrl: PLAIN.webhook }] },
    },
  });
  projectId = project.id;
});

test.afterAll(async () => {
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test('encryptSecrets_dryRun_writesNothingAndPrintsNoValue', async () => {
  const { stdout } = await runScript();
  expect(stdout).toContain('Dry run');
  expect(stdout).not.toContain('plain-');
  expect(await readStored()).toEqual({ open: 'not-a-secret', ...PLAIN });
});

test('encryptSecrets_apply_encryptsSecretsOnlyAndKeepsThemReadable', async () => {
  const { stdout } = await runScript('--apply');
  const stored = await readStored();
  expect(stored.open).toBe('not-a-secret');
  expect(decryptSecret(stored.variable, VAULT_CONTEXT.environmentVariable)).toBe(PLAIN.variable);
  expect(decryptSecret(stored.connection!, VAULT_CONTEXT.databaseConnection)).toBe(PLAIN.connection);
  expect(decryptSecret(stored.token!, VAULT_CONTEXT.jiraToken)).toBe(PLAIN.token);
  expect(decryptSecret(stored.webhook!, VAULT_CONTEXT.slackWebhook)).toBe(PLAIN.webhook);
  expect(JSON.stringify(stored)).not.toContain('plain');
  expect(stdout).not.toContain('enc:v1:');
});

test('encryptSecrets_applyAgain_changesNothing', async () => {
  const before = await readStored();
  await runScript('--apply');
  expect(await readStored()).toEqual(before);
});

test('encryptSecrets_unknownArgument_fails', async () => {
  await expect(runScript('--aply')).rejects.toMatchObject({ code: 1 });
});
