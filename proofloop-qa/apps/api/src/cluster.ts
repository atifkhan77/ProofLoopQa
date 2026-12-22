import cluster from 'node:cluster';
import os from 'node:os';
import { workerCount } from './config'; // also loads .env and validates the secrets once, before forking

/**
 * Production entry (PERF-04): runs WEB_CONCURRENCY API processes behind one port.
 *
 * - Default 1: behaves exactly like `node dist/index.js`.
 * - Shared state is already external: Postgres, BullMQ/Redis, and the rate-limit counters
 *   (Redis, lib/rate-limit-store.ts), so requests can land on any process.
 * - Each process has its own Prisma pool (default num_cpus*2+1 connections): keep
 *   WEB_CONCURRENCY x pool size below Postgres max_connections (100 by default), or set
 *   `connection_limit` in DATABASE_URL.
 * - A crashed process is replaced; a crash loop (5 exits within 60 s) stops respawning, and the
 *   primary exits with an error once no process is left, so that a supervisor notices.
 */
const workers = workerCount(process.env.WEB_CONCURRENCY, os.availableParallelism());
/** Longer than the time a process gives its open requests (lib/lifecycle.ts). */
const SHUTDOWN_TIMEOUT_MS = 15_000;
const CRASH_WINDOW_MS = 60_000;
const MAX_CRASHES = 5;

const livingProcesses = () => Object.values(cluster.workers ?? {}).flatMap((worker) => (worker ? [worker] : []));

function runPrimary(): void {
  console.log(`PROOFLOOP API cluster: starting ${workers} processes`);
  for (let i = 0; i < workers; i++) cluster.fork();

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    // The plain signal, not worker.kill(): that one disconnects first and skips the process's own handler.
    for (const worker of livingProcesses()) worker.process.kill('SIGTERM');
    setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  let crashes: number[] = [];
  cluster.on('exit', (worker, code, signal) => {
    if (shuttingDown) {
      if (livingProcesses().length === 0) process.exit(0);
      return;
    }
    const now = Date.now();
    crashes = [...crashes.filter((at) => now - at <= CRASH_WINDOW_MS), now];
    console.error(`[cluster] process ${worker.process.pid} exited (${signal ?? code})`);
    if (crashes.length < MAX_CRASHES) {
      cluster.fork();
      return;
    }
    console.error('[cluster] crash loop detected, not respawning');
    if (livingProcesses().length === 0) process.exit(1);
  });
}

if (workers > 1 && cluster.isPrimary) runPrimary();
else require('./index');
