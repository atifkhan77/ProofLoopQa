import { createHash } from 'node:crypto';
import type { JobsOptions, Queue } from 'bullmq';
import type { Redis } from 'ioredis';

/** Must match apps/api/src/lib/queue.ts. */
export const EXECUTION_QUEUE = 'automation-executions';

/** Everything else is read from the database when the run starts. */
export interface ExecutionJobData {
  executionId: string;
}

/** jobId = execution ID, so a run can never be queued twice. Same retention as the API's producer. */
export const jobOptions = (executionId: string): JobsOptions => ({
  jobId: executionId,
  removeOnComplete: 1000,
  removeOnFail: 5000,
});

/**
 * Identifies the workers that share one queue. Docker is shared by every worker on the host, so
 * containers carry this scope and a worker only ever cleans up after its own queue.
 */
export function queueScope(redisUrl: string): string {
  const { hostname, port, pathname } = new URL(redisUrl);
  return createHash('sha256').update(`${hostname}:${port}${pathname}/${EXECUTION_QUEUE}`).digest('hex').slice(0, 12);
}

/** True while some worker process holds (and keeps renewing) the job's lock. */
export async function hasJobLock(redis: Redis, queue: Queue, jobId: string): Promise<boolean> {
  return (await redis.exists(`${queue.toKey(jobId)}:lock`)) === 1;
}
