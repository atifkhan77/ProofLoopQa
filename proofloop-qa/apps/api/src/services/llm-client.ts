import axios from 'axios';
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';
import { buildProviderRequest, readCompletionText, readLlmConfig, type LlmConfig, type LlmMessages, type LlmProvider } from './ai/provider';

export interface LlmTextRequest extends LlmMessages {
  /** Budget for the whole call, retries included. */
  timeoutMs?: number;
}

export interface LlmJsonRequest<T> extends LlmTextRequest {
  /** Output is untrusted: it is only returned when it matches this schema. */
  schema: ZodType<T, ZodTypeDef, unknown>;
}

export interface LlmJsonResult<T> {
  data: T;
  model: string;
}

export interface LlmStatus {
  configured: boolean;
  provider: LlmProvider | null;
  model: string | null;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const BASE_DELAY_MS = 500;

class UnusableCompletionError extends Error {}

export const isLlmConfigured = (): boolean => readLlmConfig() !== null;

/** For display. Never includes the key or the base URL. */
export function getLlmStatus(): LlmStatus {
  const config = readLlmConfig();
  return { configured: config !== null, provider: config?.provider ?? null, model: config?.model ?? null };
}

/** Delay before the next attempt: the provider's Retry-After if given, else exponential with full jitter. */
export function retryDelayMs(attempt: number, retryAfter: unknown, random: () => number = Math.random): number {
  const seconds = typeof retryAfter === 'string' && retryAfter.trim() !== '' ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  return Math.round(random() * BASE_DELAY_MS * 2 ** (attempt - 1));
}

const isRetryable = (error: unknown): boolean => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 429 || (status !== undefined && status >= 500);
};

/** Provider error bodies and parser messages can quote the prompt or the key, so neither is logged. */
function describeFailure(error: unknown): string {
  if (axios.isCancel(error)) return 'timeout';
  if (axios.isAxiosError(error)) return ['HTTP request failed', error.code, error.response?.status].filter(Boolean).join(' ');
  if (error instanceof ZodError) return `answer does not match the schema (${error.issues.length} issue(s))`;
  if (error instanceof SyntaxError) return 'answer is not valid JSON';
  return error instanceof UnusableCompletionError ? error.message : 'unexpected error';
}

async function postOnce(config: LlmConfig, messages: LlmMessages, timeoutMs: number): Promise<string> {
  const { url, headers, body } = buildProviderRequest(config, messages);
  const response = await axios.post<unknown>(url, body, {
    headers,
    // The signal bounds the whole exchange; axios' own timeout only covers socket inactivity.
    signal: AbortSignal.timeout(timeoutMs),
    maxRedirects: 0,
    maxContentLength: MAX_RESPONSE_BYTES,
  });
  const text = readCompletionText(config.provider, response.data);
  if (text === null) throw new UnusableCompletionError('answer is empty, cut off or refused');
  return text;
}

async function postWithRetry(config: LlmConfig, messages: LlmMessages, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 1; ; attempt++) {
    try {
      return await postOnce(config, messages, Math.max(1, deadline - Date.now()));
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) throw error;
      const retryAfter: unknown = axios.isAxiosError(error) ? error.response?.headers['retry-after'] : undefined;
      const delay = retryDelayMs(attempt, retryAfter);
      if (Date.now() + delay >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

function parseJson(content: string): unknown {
  const text = content.trim();
  try {
    return JSON.parse(text);
  } catch (error) {
    // Models often add a code fence despite instructions. Greedy: the JSON itself may contain ``` in a string.
    const fenced = /```(?:json)?\s*([\s\S]*)```/.exec(text);
    if (!fenced) throw error;
    return JSON.parse(fenced[1]);
  }
}

async function complete<T>(request: LlmTextRequest, parse: (text: string) => T): Promise<LlmJsonResult<T> | null> {
  const config = readLlmConfig();
  if (!config) return null;
  try {
    const text = await postWithRetry(config, request, request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    return { data: parse(text), model: config.model };
  } catch (error) {
    console.warn(`[llm-client] no usable completion from ${config.provider}: ${describeFailure(error)}`);
    return null;
  }
}

/**
 * Asks the configured model for JSON. Returns null when no provider is configured or the answer is
 * unusable, so that every caller has to provide a deterministic fallback.
 */
export const completeJson = <T>(request: LlmJsonRequest<T>): Promise<LlmJsonResult<T> | null> =>
  complete(request, (text) => request.schema.parse(parseJson(text)));

/** Same contract for plain text answers (e.g. source code). The caller must validate the text. */
export const completeText = (request: LlmTextRequest): Promise<LlmJsonResult<string> | null> => complete(request, (text) => text);
