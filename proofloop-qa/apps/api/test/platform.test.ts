import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseTrustProxy, workerCount } from '../src/config';
import { requestId } from '../src/middlewares/request-id';

describe('config', () => {
  it.each([
    ['unset_trustsNoProxy', undefined, 0],
    ['empty_trustsNoProxy', '', 0],
    ['one_trustsOneHop', '1', 1],
  ])('parseTrustProxy_%s', (_name, value, expected) => {
    expect(parseTrustProxy(value)).toBe(expected);
  });

  it.each(['true', '-1', '1.5'])('parseTrustProxy_invalidValue%s_throws', (value) => {
    expect(() => parseTrustProxy(value)).toThrow('TRUST_PROXY');
  });

  it.each([
    ['unset_isOne', undefined, 1],
    ['moreThanCpus_isCapped', '64', 8],
    ['withinCpus_isKept', '3', 3],
    ['garbage_isOne', 'many', 1],
  ])('workerCount_%s', (_name, value, expected) => {
    expect(workerCount(value, 8)).toBe(expected);
  });
});

describe('requestId', () => {
  const run = (incoming?: string) => {
    const headers: Record<string, string> = {};
    const next = vi.fn();
    requestId({ get: () => incoming } as unknown as Request, { setHeader: (k: string, v: string) => (headers[k] = v) } as unknown as Response, next);
    return { id: headers['X-Request-Id'], next };
  };

  it('requestId_withoutHeader_generatesUuid', () => {
    const { id, next } = run();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(next).toHaveBeenCalledOnce();
  });

  it('requestId_withValidHeader_keepsIt', () => {
    expect(run('edge-12345678').id).toBe('edge-12345678');
  });

  it('requestId_withLogInjection_replacesIt', () => {
    expect(run('abcdefgh\nfake log line').id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('createShutdown', () => {
  afterEach(() => vi.resetModules());

  it('shutdown_withOpenRequest_finishesItBeforeCleaningUp', async () => {
    const { createShutdown, isShuttingDown } = await import('../src/lib/lifecycle');
    const events: string[] = [];
    let finish: () => void = () => undefined;
    let received: () => void = () => undefined;
    const requestArrived = new Promise<void>((resolve) => (received = resolve));
    const server = http.createServer((_req, res) => {
      finish = () => res.end('done');
      received();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const response = fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { headers: { connection: 'close' } }).then((r) => r.text());
    await requestArrived;
    const shutdown = createShutdown(server, {
      cleanUp: async () => void events.push('cleanUp'),
      exit: (code) => void events.push(`exit ${code}`),
    });

    const stopped = shutdown('SIGTERM');
    const eventsWhileOpen = [...events];
    finish();
    await stopped;

    expect(isShuttingDown()).toBe(true);
    expect(eventsWhileOpen).toEqual([]);
    expect(await response).toBe('done');
    expect(events).toEqual(['cleanUp', 'exit 0']);
  });

  it('shutdown_withFailingCleanUp_exitsWithError', async () => {
    const { createShutdown } = await import('../src/lib/lifecycle');
    const server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const exit = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await createShutdown(server, { cleanUp: () => Promise.reject(new Error('db gone')), exit })('SIGTERM');

    expect(exit).toHaveBeenCalledWith(1);
  });
});
