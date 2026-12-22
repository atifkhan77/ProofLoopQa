/**
 * Runs the Playwright suite against an isolated stack (own database, Redis DB and ports).
 *
 *   node scripts/e2e.mjs defects-api risks-ui     run matching spec files on one free slot
 *   node scripts/e2e.mjs --shards=3               run the full suite split over 3 stacks
 *
 * The development database is never touched: every slot uses proofloop_e2e_<slot>.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireSlot } from './lib-slots.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.loadEnvFile(path.join(root, '.env'));

const LOCK_PORT = 45100;
const LOW_MEMORY_BYTES = 2 * 1024 ** 3;
// One stack needs about 1 GB: with little memory left, a second one only causes swapping and timeouts.
const maxStacks = () => Number(process.env.E2E_MAX_STACKS) || (os.freemem() < LOW_MEMORY_BYTES ? 1 : 2);
const args = process.argv.slice(2);
const shardArg = args.find((arg) => arg.startsWith('--shards='));
const shards = shardArg ? Number(shardArg.split('=')[1]) : 1;
const passthrough = args.filter((arg) => arg !== shardArg);

if (!Number.isInteger(shards) || shards < 1) throw new Error('--shards must be a positive integer');

function slotEnv(slot) {
  const database = new URL(process.env.DATABASE_URL);
  database.pathname = `/proofloop_e2e_${slot}`;
  database.searchParams.set('connection_limit', '5');
  const redis = new URL(process.env.REDIS_URL || 'redis://localhost:6380');
  redis.pathname = `/${slot + 1}`;
  const [api, web, target] = [4100 + slot, 5200 + slot, 4900 + slot];
  return {
    ...process.env,
    E2E_SLOT: String(slot),
    E2E_API_PORT: String(api),
    E2E_WEB_PORT: String(web),
    E2E_TARGET_PORT: String(target),
    DATABASE_URL: database.toString(),
    REDIS_URL: redis.toString(),
    PORT: String(api),
    FRONTEND_URL: `http://localhost:${web}`,
    CORS_ORIGINS: '',
    VITE_API_URL: `http://localhost:${api}/api`,
    EVIDENCE_STORAGE_DIR: path.join(root, 'storage', `e2e-${slot}`),
    // Deterministic output: a developer's real AI key must not be spent by tests.
    // ssrf-guard.ts honours SSRF_ALLOWED_TARGETS only with NODE_ENV=test.
    NODE_ENV: 'test',
    AI_PROVIDER: 'openai',
    AI_API_KEY: '',
  };
}

/** Runs a package binary through node directly: no shell, so arguments need no quoting. */
function run(binary, binaryArgs, env, prefix) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, 'node_modules', binary), ...binaryArgs], { cwd: root, env });
    const forward = (stream, out) => {
      let buffer = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop();
        for (const line of lines) out.write(`${prefix}${line}\n`);
      });
      stream.on('end', () => buffer && out.write(`${prefix}${buffer}\n`));
    };
    forward(child.stdout, process.stdout);
    forward(child.stderr, process.stderr);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

async function runShard(index) {
  const { slot, release } = await acquireSlot(LOCK_PORT, maxStacks);
  const env = slotEnv(slot);
  const prefix = shards > 1 ? `[${index}/${shards}] ` : '';
  try {
    const schema = 'packages/prisma/schema.prisma';
    const pushed = await run('prisma/build/index.js', ['db', 'push', `--schema=${schema}`, '--skip-generate', '--accept-data-loss'], env, prefix);
    if (pushed !== 0) return pushed;
    const shard = shards > 1 ? [`--shard=${index}/${shards}`] : [];
    return await run('@playwright/test/cli.js', ['test', '-c', 'apps/web/playwright.config.ts', ...shard, ...passthrough], env, prefix);
  } finally {
    release();
  }
}

const codes = await Promise.all(Array.from({ length: shards }, (_, i) => runShard(i + 1)));
process.exit(codes.every((code) => code === 0) ? 0 : 1);
