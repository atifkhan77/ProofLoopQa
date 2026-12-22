import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { completeJson, completeText, getLlmStatus, isLlmConfigured, retryDelayMs } from '../src/services/llm-client';

/** Boundary fake: a local HTTP server that plays the provider. Each request takes the next reply. */
interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  /** Accept the request and never answer. */
  hang?: boolean;
}
interface Received {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

const KEY = 'test-fake-key-12345';
const PROMPT = 'confidential requirement text';
const schema = z.object({ ok: z.boolean() });
const ask = (timeoutMs?: number) => completeJson({ system: 'sys', prompt: PROMPT, schema, timeoutMs });

const openAi = (content: unknown, finish_reason = 'stop'): Reply => ({ body: { choices: [{ message: { content }, finish_reason }] } });
const anthropic = (text: string, stop_reason = 'end_turn'): Reply => ({
  body: { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }], stop_reason },
});

let server: http.Server;
let replies: Reply[];
let received: Received[];
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  replies = [];
  received = [];
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      received.push({ url: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : {} });
      const reply = replies.shift() ?? { status: 500 };
      if (reply.hang) return;
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...reply.headers });
      res.end(JSON.stringify(reply.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  vi.stubEnv('AI_PROVIDER', 'openai');
  vi.stubEnv('AI_API_KEY', KEY);
  vi.stubEnv('AI_BASE_URL', `http://127.0.0.1:${port}/v1/`);
  vi.stubEnv('AI_MODEL', 'test-model');
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe('completeJson request', () => {
  it('completeJson_withOpenAiProvider_postsChatCompletionWithBearerKey', async () => {
    replies = [openAi('{"ok":true}')];
    const result = await ask();
    expect(result).toEqual({ data: { ok: true }, model: 'test-model' });
    expect(received[0].url).toBe('/v1/chat/completions');
    expect(received[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(received[0].body).toMatchObject({ model: 'test-model', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: PROMPT }] });
  });

  it('completeJson_withAnthropicProvider_postsMessagesRequestAndReadsTextBlocks', async () => {
    vi.stubEnv('AI_PROVIDER', 'anthropic');
    replies = [anthropic('{"ok":true}')];
    const result = await ask();
    expect(result?.data).toEqual({ ok: true });
    expect(received[0].url).toBe('/v1/messages');
    expect(received[0].headers).toMatchObject({ 'x-api-key': KEY, 'anthropic-version': '2026-10-21' });
    expect(received[0].headers.authorization).toBeUndefined();
    expect(received[0].body).toEqual({ model: 'test-model', max_tokens: 16000, system: 'sys', messages: [{ role: 'user', content: PROMPT }] });
  });

  it('completeJson_withLocalProviderAndNoKey_callsLocalhostWithoutAuthorization', async () => {
    vi.stubEnv('AI_PROVIDER', 'local');
    vi.stubEnv('AI_API_KEY', '');
    replies = [openAi('{"ok":true}')];
    const result = await ask();
    expect(result?.data).toEqual({ ok: true });
    expect(received[0].headers.authorization).toBeUndefined();
  });

  it('completeJson_withoutProvider_returnsNullWithoutCalling', async () => {
    vi.stubEnv('AI_API_KEY', '');
    expect(await ask()).toBeNull();
    expect(received).toHaveLength(0);
  });
});

describe('completeJson answer handling', () => {
  it.each([
    ['fenced JSON', '```json\n{"ok":true}\n```'],
    ['JSON after a sentence', 'Here it is:\n```\n{"ok":true}\n```\nDone.'],
  ])('completeJson_with %s_returnsData', async (_name, content) => {
    replies = [openAi(content)];
    expect((await ask())?.data).toEqual({ ok: true });
  });

  it.each<[string, Reply]>([
    ['malformed JSON', openAi('{"ok": tru')],
    ['a schema mismatch', openAi('{"ok":"yes"}')],
    ['a cut-off answer', openAi('{"ok":true}', 'length')],
    ['non-text content', openAi(null)],
    ['another response shape', { body: { hello: 'world' } }],
    ['an oversized body', { body: { filler: 'x'.repeat(1024 * 1024 + 1) } }],
  ])('completeJson_with %s_returnsNullWithoutRetry', async (_name, reply) => {
    replies = [reply, openAi('{"ok":true}')];
    expect(await ask()).toBeNull();
    expect(received).toHaveLength(1);
  });

  it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('completeJson_withAnthropicStopReason_%s_returnsNull', async (stopReason) => {
    vi.stubEnv('AI_PROVIDER', 'anthropic');
    replies = [anthropic('{"ok":true}', stopReason)];
    expect(await ask()).toBeNull();
  });

  it('completeJson_withRedirect_doesNotFollowIt', async () => {
    replies = [{ status: 307, headers: { location: '/elsewhere' } }, openAi('{"ok":true}')];
    expect(await ask()).toBeNull();
    expect(received).toHaveLength(1);
  });
});

describe('completeJson retries', () => {
  it.each([429, 503])('completeJson_with %i ThenSuccess_retriesAndReturnsData', async (status) => {
    replies = [{ status, headers: { 'retry-after': '0' } }, openAi('{"ok":true}')];
    expect((await ask())?.data).toEqual({ ok: true });
    expect(received).toHaveLength(2);
  });

  it('completeJson_withPersistent429_stopsAfterThreeAttempts', async () => {
    replies = Array.from({ length: 5 }, () => ({ status: 429, headers: { 'retry-after': '0' } }));
    expect(await ask()).toBeNull();
    expect(received).toHaveLength(3);
  });

  it('completeJson_with401_doesNotRetry', async () => {
    replies = [{ status: 401 }];
    expect(await ask()).toBeNull();
    expect(received).toHaveLength(1);
  });

  it('completeJson_whenRetryAfterExceedsTheBudget_givesUpImmediately', async () => {
    replies = [{ status: 429, headers: { 'retry-after': '3600' } }];
    expect(await ask(5_000)).toBeNull();
    expect(received).toHaveLength(1);
  });

  it('completeJson_whenProviderHangs_returnsNullAfterTheTimeout', async () => {
    replies = [{ hang: true }];
    expect(await ask(100)).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeout'));
  });

  it('retryDelayMs_withoutRetryAfter_growsExponentiallyWithJitter', () => {
    expect([1, 2, 3].map((attempt) => retryDelayMs(attempt, undefined, () => 1))).toEqual([500, 1000, 2000]);
    expect(retryDelayMs(3, undefined, () => 0)).toBe(0);
    expect(retryDelayMs(1, '2')).toBe(2000);
  });
});

describe('secrets and status', () => {
  it('completeJson_whenProviderEchoesKeyAndPrompt_logsNeither', async () => {
    replies = [{ status: 400, body: { error: { message: `bad key ${KEY} for ${PROMPT}` } } }, openAi(`${PROMPT} is not JSON`)];
    await ask();
    await ask();
    const logged = warn.mock.calls.flat().join('\n');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain(PROMPT);
  });

  it('getLlmStatus_whenConfigured_reportsProviderAndModelOnly', () => {
    expect(getLlmStatus()).toEqual({ configured: true, provider: 'openai', model: 'test-model' });
  });

  it.each([
    ['anthropic without a model', { AI_PROVIDER: 'anthropic', AI_MODEL: '' }, 'claude-opus-5-6'],
    ['openai without a model', { AI_MODEL: '' }, 'gpt-4o-mini'],
  ])('getLlmStatus_with %s_usesTheDefault', (_name, env, model) => {
    Object.entries(env).forEach(([name, value]) => vi.stubEnv(name, value));
    expect(getLlmStatus().model).toBe(model);
  });

  it.each([
    ['an unknown provider', { AI_PROVIDER: 'other' }],
    ['a local provider without a base URL', { AI_PROVIDER: 'local', AI_BASE_URL: '' }],
    ['a local provider without a model', { AI_PROVIDER: 'local', AI_MODEL: '' }],
  ])('isLlmConfigured_with %s_returnsFalse', (_name, env) => {
    Object.entries(env).forEach(([name, value]) => vi.stubEnv(name, value));
    expect(isLlmConfigured()).toBe(false);
  });

  it('completeText_withPlainText_returnsItUnparsed', async () => {
    replies = [openAi('const a = 1;')];
    expect(await completeText({ system: 's', prompt: 'p' })).toEqual({ data: 'const a = 1;', model: 'test-model' });
  });
});
