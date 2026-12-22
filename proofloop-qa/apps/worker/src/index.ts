import './env';

import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { prisma } from '@proofloop/prisma';
import { vaultKey } from '@proofloop/shared';
import { createJobProcessor } from './job-processor';
import { notifyRunFailed } from './notifier';
import { EXECUTION_QUEUE, hasJobLock, queueScope, type ExecutionJobData } from './queue';
import { reconcileRuns } from './recovery';
import { collectNoArtifacts } from './sandbox/artifacts';
import { sweepLeftovers } from './sandbox/leftovers';
import { runInSandbox } from './sandbox/sandbox';

vaultKey(); // fail at startup, not in the middle of the first run, when the key is missing

const MAINTENANCE_INTERVAL_MS = Number(process.env.WORKER_MAINTENANCE_INTERVAL_MS) || 30_000;
const SHUTDOWN_TIMEOUT_MS = 30_000;
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6380';
const scope = queueScope(redisUrl);

// Workers require maxRetriesPerRequest: null (BullMQ blocking commands).
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const queue = new Queue<ExecutionJobData>(EXECUTION_QUEUE, { connection });
const shutdown = new AbortController();
const processor = createJobProcessor({
  scope,
  runInSandbox,
  collectArtifacts: collectNoArtifacts,
  notifyRunFailed,
  shutdown: shutdown.signal,
});

// Each run is a Docker container with up to SANDBOX_CPUS/SANDBOX_MEMORY: keep parallel runs low.
const concurrency = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 1);
const worker = new Worker<ExecutionJobData>(EXECUTION_QUEUE, processor.process, { connection, concurrency });

/** Repairs what a crash or a lost queue left behind: at startup, then periodically. */
async function maintain(): Promise<void> {
  try {
    const { requeued, failed } = await reconcileRuns(queue, processor.isActive);
    if (requeued + failed > 0) console.log(`[recovery] ${requeued} run(s) queued again, ${failed} lost run(s) marked FAILED`);
    const removed = await sweepLeftovers(scope, async (id) => processor.isActive(id) || (await hasJobLock(connection, queue, id)));
    if (removed > 0) console.log(`[recovery] ${removed} leftover container(s) or temp directories removed`);
  } catch (error) {
    console.error(`[recovery] ${(error as Error).message}`);
  }
}

let maintenance: Promise<void> = Promise.resolve();
let maintenanceTimer: NodeJS.Timeout | undefined;
function scheduleMaintenance(delayMs: number): void {
  maintenanceTimer = setTimeout(() => {
    maintenance = maintain().finally(() => {
      if (!shutdown.signal.aborted) scheduleMaintenance(MAINTENANCE_INTERVAL_MS);
    });
  }, delayMs);
}

worker.once('ready', () => {
  // Playwright's webServer config waits for this line before running tests.
  console.log('PROOFLOOP Worker ready. Listening for execution jobs...');
  scheduleMaintenance(0);
});

worker.on('failed', (job, error) => console.error(`[worker] Job ${job?.id} failed: ${error.message}`));

// Connection and processing errors (e.g. Redis restarts). The worker reconnects on its own.
worker.on('error', (error) => console.error(`[worker] ${error.message}`));
queue.on('error', (error) => console.error(`[queue] ${error.message}`));

/** Stops running sandboxes, hands their runs back to the queue, then closes the connections. */
async function stop(signal: string): Promise<void> {
  if (shutdown.signal.aborted) return;
  console.log(`[worker] ${signal} received, closing...`);
  setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
  clearTimeout(maintenanceTimer);
  shutdown.abort();
  await worker.close();
  await maintenance;
  await queue.close();
  await prisma.$disconnect();
  connection.disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void stop('SIGINT'));
process.on('SIGTERM', () => void stop('SIGTERM'));
