import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TARGET = 'http://127.0.0.1:4999/';

/** The allow list is read when the module loads, so every case loads a fresh copy. */
async function loadGuard(nodeEnv: string) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('SSRF_ALLOWED_TARGETS', '127.0.0.1:4999');
  vi.resetModules();
  return import('../src/utils/ssrf-guard');
}

describe('SSRF_ALLOWED_TARGETS', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(['production', 'development', ''])('allowedTargets_nodeEnv"%s"_isIgnored', async (nodeEnv) => {
    const guard = await loadGuard(nodeEnv);

    await expect(guard.assertSafeUrl(TARGET)).rejects.toThrow(/^SSRF Blocked/);
    await expect(guard.assertSafeHost('127.0.0.1', '4999')).rejects.toThrow(/^SSRF Blocked/);
    expect(() => guard.checkRedirect({ protocol: 'http:', hostname: '127.0.0.1', port: 4999 })).toThrow(/^SSRF Blocked/);
  });

  it('allowedTargets_nodeEnvTest_allowsOnlyTheListedHostAndPort', async () => {
    const guard = await loadGuard('test');

    await expect(guard.assertSafeUrl(TARGET)).resolves.toBeInstanceOf(URL);
    await expect(guard.assertSafeUrl('http://127.0.0.1:5000/')).rejects.toThrow(/^SSRF Blocked/);
  });
});
