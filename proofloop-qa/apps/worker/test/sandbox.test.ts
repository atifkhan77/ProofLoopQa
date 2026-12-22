import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { queueScope } from '../src/queue';
import { createContainerArgs } from '../src/sandbox/docker';
import { parseTempDirName, tempDirPrefix } from '../src/sandbox/leftovers';
import { runProcess } from '../src/sandbox/process';
import { cloneArgs, detectPlaywrightVersion, isValidBranch } from '../src/sandbox/repository';
import { checkRepositoryUrl, isPublicAddress } from '../src/sandbox/repository-url';
import { readSingleFile } from '../src/sandbox/tar';
import { baseUrlSecrets, buildEnvironment, containerBaseUrl } from '../src/sandbox/workspace';

const RUN_ID = '3f2b8c1e-0d4a-4f6b-9a7c-1234567890ab';

afterEach(() => vi.unstubAllEnvs());

describe('checkRepositoryUrl', () => {
  const publicHost = async () => ['140.82.121.4'];

  it('checkRepositoryUrl_publicHost_pinsTheCheckedAddress', async () => {
    const target = await checkRepositoryUrl('https://github.com/acme/shop', publicHost);
    expect(target).toEqual({ url: 'https://github.com/acme/shop', pin: 'github.com:443:140.82.121.4' });
  });

  it.each([
    ['notAUrl', 'nonsense', /not valid/],
    ['fileProtocol', 'file:///etc/passwd', /http or https/],
    ['sshProtocol', 'ssh://git@github.com/a/b', /http or https/],
    ['credentials', 'https://user:test-fake-token@github.com/a/b', /credentials/],
    ['loopback', 'http://127.0.0.1:3000/a', /not a public address/],
    ['loopbackV6', 'http://[::1]/a', /not a public address/],
    ['metadataService', 'http://169.254.169.254/latest', /not a public address/],
    ['decimalLoopback', 'http://2130706433/a', /not a public address/],
  ])('checkRepositoryUrl_%s_isRejected', async (_name, url, message) => {
    await expect(checkRepositoryUrl(url, publicHost)).rejects.toThrow(message);
  });

  it('checkRepositoryUrl_oneOfSeveralAddressesPrivate_isRejected', async () => {
    await expect(checkRepositoryUrl('https://evil.example/a', async () => ['140.82.121.4', '10.0.0.5'])).rejects.toThrow(/not a public/);
  });

  it('checkRepositoryUrl_unresolvableHost_isRejected', async () => {
    const failing = async () => Promise.reject(new Error('ENOTFOUND'));
    await expect(checkRepositoryUrl('https://nope.example/a', failing)).rejects.toThrow(/could not be resolved/);
  });

  it('checkRepositoryUrl_allowedInternalHost_isAccepted', async () => {
    vi.stubEnv('REPOSITORY_ALLOWED_HOSTS', 'git.internal.example');
    const target = await checkRepositoryUrl('https://git.internal.example/a', async () => ['10.0.0.5']);
    expect(target.pin).toBeNull();
  });

  it('isPublicAddress_mappedIPv4Loopback_isNotPublic', () => {
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
  });
});

describe('repository', () => {
  it('cloneArgs_always_disableRedirectsHooksAndStoredCredentials', () => {
    const args = cloneArgs({ url: 'https://h.example/r', pin: 'h.example:443:1.2.3.4' }, 'main', '/tmp/x');
    expect(args).toEqual(expect.arrayContaining(['credential.helper=', 'http.followRedirects=false', 'protocol.allow=never', 'http.curloptResolve=h.example:443:1.2.3.4']));
    expect(args.slice(-3)).toEqual(['--', 'https://h.example/r', '/tmp/x']);
  });

  it.each([['main', true], ['feature/a-1', true], ['--upload-pack=x', false], ['a..b', false], ['a b', false]])('isValidBranch_%s_is%s', (branch, valid) => {
    expect(isValidBranch(branch)).toBe(valid);
  });

  it('detectPlaywrightVersion_lockfileThenExactPin_returnsVersion', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'worker-unit-'));
    try {
      await fs.writeFile(path.join(dir, 'package.json'), '{"devDependencies":{"@playwright/test":"1.45.0"}}');
      expect(await detectPlaywrightVersion(dir, '')).toBe('1.45.0');
      await fs.writeFile(path.join(dir, 'package-lock.json'), '{"packages":{"node_modules/@playwright/test":{"version":"1.50.1"}}}');
      expect(await detectPlaywrightVersion(dir, '')).toBe('1.50.1');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('createContainerArgs', () => {
  const spec = { name: 'n', scope: 's', executionId: RUN_ID, image: 'img', network: 'net', envFile: 'e', reachHost: false, command: ['bash', '/work/run.sh'] };

  it('createContainerArgs_always_appliesLimitsAndLabels', () => {
    const args = createContainerArgs(spec).join(' ');
    for (const expected of ['--cap-drop ALL', 'no-new-privileges', '--pids-limit 1024', '--memory 4g --memory-swap 4g', '--network net', '--log-driver none', `proofloop.scope=s`, `proofloop.execution=${RUN_ID}`]) {
      expect(args).toContain(expected);
    }
    expect(args).not.toContain('host.docker.internal');
    expect(args.endsWith('img bash /work/run.sh')).toBe(true);
  });

  it('createContainerArgs_testsTargetTheHost_mapsTheHostName', () => {
    expect(createContainerArgs({ ...spec, reachHost: true })).toContain('host.docker.internal:host-gateway');
  });
});

describe('buildEnvironment', () => {
  it('buildEnvironment_localBaseUrl_pointsAtTheDockerHost', () => {
    const env = buildEnvironment('http://localhost:3000/', null, [{ key: 'A', value: '1', isSecret: false }]);
    expect(env).toEqual({ lines: ['CI=1', 'BASE_URL=http://host.docker.internal:3000', 'A=1'], baseUrl: 'http://host.docker.internal:3000', reachHost: true, skipped: [] });
  });

  it('buildEnvironment_unsafeVariables_areSkippedAndNamed', () => {
    const variables = ['PATH', 'bad-name', 'MULTI'].map((key) => ({ key, value: key === 'MULTI' ? 'a\nPATH=/x' : 'v', isSecret: false }));
    const env = buildEnvironment('https://qa.example.com', '/work/repo', variables);
    expect(env.skipped).toEqual(['PATH', 'bad-name', 'MULTI']);
    expect(env.lines).toEqual(['CI=1', 'BASE_URL=https://qa.example.com', 'REPO_DIR=/work/repo']);
    expect(env.reachHost).toBe(false);
  });

  it('containerBaseUrl_notAUrl_isIgnored', () => {
    expect(containerBaseUrl('x\nPATH=/evil')).toBeNull();
  });

  it('baseUrlSecrets_urlWithPassword_returnsRawAndDecodedPassword', () => {
    expect(baseUrlSecrets('https://u:p%40ss@h.example')).toEqual(['p%40ss', 'p@ss']);
  });
});

describe('leftovers', () => {
  const scope = queueScope('redis://localhost:6380/1');

  it('parseTempDirName_ownDirectory_returnsTheRun', () => {
    expect(parseTempDirName(`${path.basename(tempDirPrefix(scope, RUN_ID))}aB3xYz`, scope)).toBe(RUN_ID);
  });

  it('parseTempDirName_otherQueueOrUnrelatedName_returnsNull', () => {
    const other = queueScope('redis://localhost:6380/2');
    expect(parseTempDirName(`${path.basename(tempDirPrefix(other, RUN_ID))}aB3xYz`, scope)).toBeNull();
    expect(parseTempDirName('proofloop-index.css.bak', scope)).toBeNull();
  });

  it('queueScope_differentCredentialsSameQueue_isEqual', () => {
    expect(queueScope('redis://u:test-fake@localhost:6380/1')).toBe(scope);
  });
});

describe('readSingleFile', () => {
  const entry = (type: string, content: string) => {
    const header = Buffer.alloc(512);
    header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
    header.write(type, 156, 'latin1');
    return Buffer.concat([header, Buffer.from(content), Buffer.alloc((512 - (content.length % 512)) % 512)]);
  };

  it('readSingleFile_regularFileAfterMetadata_returnsContent', () => {
    expect(readSingleFile(Buffer.concat([entry('x', '11 mtime=1\n'), entry('0', '{"a":1}')]))?.toString()).toBe('{"a":1}');
  });

  it.each([['symlink', '2'], ['hardLink', '1'], ['directory', '5']])('readSingleFile_%s_returnsNull', (_name, type) => {
    expect(readSingleFile(entry(type, ''))).toBeNull();
  });

  it('readSingleFile_truncatedArchive_returnsNull', () => {
    expect(readSingleFile(entry('0', 'x'.repeat(600)).subarray(0, 700))).toBeNull();
    expect(readSingleFile(Buffer.alloc(0))).toBeNull();
  });
});

describe('runProcess', () => {
  const sleeper = ['-e', 'setInterval(() => {}, 1000); console.log("up")'];
  const run = (options: Partial<Parameters<typeof runProcess>[2]>) => runProcess(process.execPath, sleeper, { timeoutMs: 20_000, ...options });

  it('runProcess_abortedWhileRunning_stopsTheProcess', async () => {
    const controller = new AbortController();
    const result = await run({ signal: controller.signal, onStdout: () => controller.abort() });
    expect(result.code).toBeNull();
    expect(result.timedOut).toBe(false);
  });

  it('runProcess_overTheTimeout_reportsIt', async () => {
    expect(await run({ timeoutMs: 200 })).toEqual({ code: null, timedOut: true });
  });

  it('runProcess_missingCommand_resolvesWithReason', async () => {
    let output = '';
    const result = await runProcess('proofloop-no-such-command', [], { timeoutMs: 5_000, onStderr: (text) => (output += text) });
    expect(result.code).toBeNull();
    expect(output).toContain('Failed to start');
  });
});
