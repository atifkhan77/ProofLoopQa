import type { Options } from 'express-rate-limit';
import { RedisFallbackStore } from '../../lib/rate-limit-store';
import { EXECUTION_RATE_LIMIT } from '../../middlewares/rate-limiter';

/**
 * Counts executions started by a collection run against the same per-organization budget as
 * `executionRateLimiter` (same Redis keys). While Redis is down both count in process memory,
 * each on its own.
 */
const store = new RedisFallbackStore('execution');
store.init({ windowMs: 60_000 } as Options);

/** Takes one execution from the organization's budget; false = the limit is reached. */
export async function consumeExecution(organizationId: string): Promise<boolean> {
  const { totalHits } = await store.increment(`org:${organizationId}`);
  return totalHits <= EXECUTION_RATE_LIMIT;
}
