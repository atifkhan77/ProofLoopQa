import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

/** Queue consumed by apps/worker. Keep in sync with apps/worker/src/queue.ts. */
export const EXECUTION_QUEUE = 'automation-executions';

/** The worker reads everything else from the database when the run starts. */
export interface ExecutionJobData {
  executionId: string;
}

// .env is loaded by ../config (imported first in index.ts). 6380 = this repo's Redis
// (docker-compose maps 6380->6379; host 6379 belongs to another project).
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6380';

// Producer connection: enableOfflineQueue=false makes queue.add() fail fast when Redis is
// down, instead of buffering the command and hanging the HTTP request indefinitely.
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null, enableOfflineQueue: false });

export const executionQueue = new Queue<ExecutionJobData>(EXECUTION_QUEUE, {
  connection,
  defaultJobOptions: {
    // Run history lives in Postgres; don't let finished jobs pile up in Redis forever.
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

// Log Redis connection errors once per distinct message (reconnect attempts repeat them).
// Note: removing this listener did NOT crash the API in a Redis-outage test (2026-11-10).
let lastError = '';
executionQueue.on('error', (err) => {
  if (err.message !== lastError) console.error(`[queue] Redis error: ${err.message}`);
  lastError = err.message;
});
connection.on('ready', () => {
  lastError = '';
});

/** jobId = execution ID, so a run is never queued twice. Rejects quickly when Redis is down. */
export async function enqueueRun(executionId: string): Promise<void> {
  await executionQueue.add('execute-run', { executionId }, { jobId: executionId });
}

/** Best effort: the worker skips runs that are no longer PENDING, so a job left behind is harmless. */
export async function removeQueuedRun(executionId: string): Promise<void> {
  try {
    await executionQueue.remove(executionId);
  } catch (error) {
    console.error(`[queue] Could not remove the job of run ${executionId}: ${(error as Error).message}`);
  }
}
