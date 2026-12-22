import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let server: Server;
let url: string;

beforeAll(async () => {
  // Port 1 refuses connections: the store counts in memory and no real Redis is touched.
  vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1');
  vi.stubEnv('AUTH_INVITATION_RATE_LIMIT', '2');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { invitationRateLimiter } = await import('../src/middlewares/rate-limiter');
  const app = express();
  app.post('/', invitationRateLimiter, (_req, res) => void res.sendStatus(200));
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await new Promise((resolve) => server.close(resolve));
});

const post = async () => (await fetch(url, { method: 'POST' })).status;

describe('invitationRateLimiter', () => {
  it('loopbackOutsideProduction_isNotLimited', async () => {
    expect([await post(), await post(), await post()]).toEqual([200, 200, 200]);
  });

  it('productionOverLimit_answers429', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect([await post(), await post(), await post()]).toEqual([200, 200, 429]);
  });
});
