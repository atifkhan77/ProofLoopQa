/**
 * Encrypts secrets that were stored as plaintext before encryption existed.
 *
 *   node packages/prisma/scripts/encrypt-secrets.cjs           dry run: only counts
 *   node packages/prisma/scripts/encrypt-secrets.cjs --apply   writes
 *
 * - Uses DATABASE_URL and ENCRYPTION_KEY from the environment, or from the root .env. The key must
 *   be the one the API and the worker use.
 * - Idempotent: encrypted values are skipped, so it can be repeated after an interruption.
 * - Safe while the app runs: a value that changes in the meantime is left alone and counted.
 * - Refuses to write when existing encrypted values cannot be read with the current key.
 * - Prints counts only, never values. Back up the database before --apply.
 */
const fs = require('node:fs');
const path = require('node:path');
const { decryptSecret, encryptSecret, isEncrypted, vaultKey, VAULT_CONTEXT } = require('@proofloop/shared');

const BATCH_SIZE = 200;

const TARGETS = [
  { label: 'EnvironmentVariable.value (secret)', model: 'environmentVariable', field: 'value', context: VAULT_CONTEXT.environmentVariable, where: { isSecret: true } },
  { label: 'ProjectEnvironment.dbConnectionString', model: 'projectEnvironment', field: 'dbConnectionString', context: VAULT_CONTEXT.databaseConnection, where: {} },
  { label: 'Integration.jiraApiToken', model: 'integration', field: 'jiraApiToken', context: VAULT_CONTEXT.jiraToken, where: {} },
  { label: 'Integration.webhookUrl', model: 'integration', field: 'webhookUrl', context: VAULT_CONTEXT.slackWebhook, where: {} },
];

/** EMPTY (nothing to protect), PLAINTEXT, ENCRYPTED, or UNREADABLE (other key, or damaged). */
function classify(value, context) {
  if (!value) return 'EMPTY';
  if (!isEncrypted(value)) return 'PLAINTEXT';
  try {
    decryptSecret(value, context);
    return 'ENCRYPTED';
  } catch {
    return 'UNREADABLE'; // the reason is not printed: only the count matters here
  }
}

/** Yields every row of the target in ID order, without loading the whole table. */
async function* readRows(prisma, { model, field, where }) {
  let after = '';
  for (;;) {
    const rows = await prisma[model].findMany({
      where: { ...where, id: { gt: after } },
      select: { id: true, [field]: true },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
    });
    yield* rows.map((row) => ({ id: row.id, value: row[field] }));
    if (rows.length < BATCH_SIZE) return;
    after = rows[rows.length - 1].id;
  }
}

async function countValues(prisma, target) {
  const counts = { PLAINTEXT: 0, ENCRYPTED: 0, UNREADABLE: 0, EMPTY: 0 };
  for await (const row of readRows(prisma, target)) counts[classify(row.value, target.context)]++;
  return counts;
}

async function encryptTarget(prisma, target) {
  const result = { written: 0, changedMeanwhile: 0 };
  for await (const row of readRows(prisma, target)) {
    if (classify(row.value, target.context) !== 'PLAINTEXT') continue;
    const { count } = await prisma[target.model].updateMany({
      // The old value is part of the condition: a newer value must not be overwritten.
      where: { id: row.id, [target.field]: row.value },
      data: { [target.field]: encryptSecret(row.value, target.context) },
    });
    if (count === 1) result.written++;
    else result.changedMeanwhile++;
  }
  return result;
}

/** Returns the process exit code. */
async function run(prisma, { apply, log = console.log }) {
  vaultKey(); // a missing or malformed key fails before anything is read
  let plaintext = 0;
  let unreadable = 0;
  for (const target of TARGETS) {
    const counts = await countValues(prisma, target);
    plaintext += counts.PLAINTEXT;
    unreadable += counts.UNREADABLE;
    log(`${target.label}: ${counts.PLAINTEXT} plaintext, ${counts.ENCRYPTED} encrypted, ${counts.UNREADABLE} unreadable`);
  }
  if (unreadable > 0) {
    log(`${unreadable} encrypted value(s) cannot be read with the current key. Nothing was written: check ENCRYPTION_KEY.`);
    return 1;
  }
  if (!apply) {
    log(`Dry run: ${plaintext} value(s) would be encrypted. Run again with --apply to write.`);
    return 0;
  }
  let changedMeanwhile = 0;
  for (const target of TARGETS) {
    const result = await encryptTarget(prisma, target);
    changedMeanwhile += result.changedMeanwhile;
    log(`${target.label}: ${result.written} encrypted now`);
  }
  if (changedMeanwhile > 0) log(`${changedMeanwhile} value(s) changed while the script ran and were skipped. Run it again.`);
  return changedMeanwhile > 0 ? 1 : 0;
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--apply');
  if (unknown.length > 0) throw new Error(`Unknown argument ${unknown[0]}. Only --apply is supported.`);

  const envFile = path.resolve(__dirname, '../../../.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile); // variables that are already set win
  if (!process.env.ENCRYPTION_KEY) {
    console.warn('Warning: ENCRYPTION_KEY is not set. The development key derived from JWT_SECRET is used; values become unreadable when either changes.');
  }
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try {
    const database = new URL(process.env.DATABASE_URL).pathname.slice(1);
    console.log(`Database: ${database}`);
    process.exitCode = await run(prisma, { apply: args.includes('--apply') });
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    // Prisma errors can quote the values of a failed query.
    console.error(`Failed: ${error.name === 'Error' ? error.message : error.name}`);
    process.exitCode = 1;
  });
}

module.exports = { classify, run, TARGETS };
