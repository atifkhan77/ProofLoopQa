import { test, expect } from '@playwright/test';
import { API_ORIGIN } from './helpers/env';

/** Probes for load balancers and orchestrators, and the request ID that links a report to the log. */

test('live_withoutToken_answersOk', async ({ request }) => {
  const res = await request.get(`${API_ORIGIN}/api/live`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('ready_withDatabase_answersReady', async ({ request }) => {
  const res = await request.get(`${API_ORIGIN}/api/ready`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ready' });
});

test('requestId_validFromProxy_isKept', async ({ request }) => {
  const res = await request.get(`${API_ORIGIN}/api/live`, { headers: { 'X-Request-Id': 'proxy-id-12345' } });
  expect(res.headers()['x-request-id']).toBe('proxy-id-12345');
});

test('requestId_unsafeValue_isReplaced', async ({ request }) => {
  const res = await request.get(`${API_ORIGIN}/api/live`, { headers: { 'X-Request-Id': 'bad id <script>' } });
  expect(res.headers()['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
});
