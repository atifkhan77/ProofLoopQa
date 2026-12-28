import axios from 'axios';
import { assertSafeUrl, InvalidEndpointError, isSsrfError, safeAgents } from '../../utils/ssrf-guard';
import { IntegrationError } from './integration-error';

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 500;
/** Callers wait for the result, so a service that asks for a longer pause is reported instead. */
const MAX_DELAY_MS = 5_000;

export interface OutboundRequest {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface OutboundResponse {
  status: number;
  retryAfter?: string;
  data: unknown;
}

/** Sends one request. Resolves for every HTTP status; rejects only when there is no answer. */
export type Transport = (request: OutboundRequest) => Promise<OutboundResponse>;

/** Redirects are not followed: the request carries credentials meant for the configured host only. */
export const safeTransport: Transport = async ({ method, url, headers, body }) => {
  const target = await assertSafeUrl(url);
  const response = await axios.request<unknown>({
    method,
    url: target.toString(),
    headers,
    data: body,
    timeout: TIMEOUT_MS,
    signal: AbortSignal.timeout(TIMEOUT_MS), // `timeout` alone does not cover connecting
    maxRedirects: 0,
    maxContentLength: MAX_RESPONSE_BYTES,
    validateStatus: () => true,
    ...safeAgents,
    proxy: false,
  });
  const retryAfter: unknown = response.headers['retry-after'];
  return { status: response.status, retryAfter: typeof retryAfter === 'string' ? retryAfter : undefined, data: response.data };
};

export interface DeliveryOptions {
  /** Name of the target in user-facing messages, e.g. "Jira host". */
  target: string;
  /**
   * False for a write that must not happen twice: it is repeated only when the service says that
   * it did not process the request (429, 503).
   */
  repeatable: boolean;
  transport?: Transport;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

/** Retry-After as milliseconds from now: delta seconds or an HTTP date. */
export function parseRetryAfter(value: string | undefined, now: number): number | null {
  if (!value) return null;
  if (/^\s*\d+\s*$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/** Exponential backoff with full jitter; never earlier than Retry-After. Null: do not retry. */
export function retryDelay(attempt: number, retryAfterMs: number | null, random: () => number): number | null {
  const jitter = random() * Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
  if (retryAfterMs === null) return Math.round(jitter);
  return retryAfterMs > MAX_DELAY_MS ? null : Math.round(retryAfterMs + jitter);
}

const mayRetryStatus = (status: number, repeatable: boolean) =>
  status === 429 || status === 503 || (repeatable && status >= 500);

/** Errors raised before the request left this machine: nothing can have been processed. */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
};
const isTimeout = (code: string) => ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(code);

/** Describes a request without an answer by its error code only: messages can contain the URL. */
function describeFailure(error: unknown, target: string, repeatable: boolean): IntegrationError {
  if (error instanceof IntegrationError) return error;
  if (isSsrfError(error)) {
    return new IntegrationError('config', `SSRF Blocked: ${target} resolves to an unauthorized address`);
  }
  if (error instanceof InvalidEndpointError) return new IntegrationError('config', error.message);
  const code = codeOf(error);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new IntegrationError('unavailable', `${target} could not be resolved`);
  if (!repeatable && !NOT_SENT.has(code)) {
    return new IntegrationError('unknown_outcome', `${target} did not confirm the request. Check there whether it was processed before you try again.`);
  }
  if (isTimeout(code)) return new IntegrationError('unavailable', `${target} did not answer in time`);
  return new IntegrationError('unavailable', `${target} could not be reached${code ? ` (${code})` : ''}`);
}

/** Timeouts are not repeated: a caller would wait for several of them in a row. */
const mayRetryFailure = (code: string, repeatable: boolean) =>
  code === 'ECONNREFUSED' || code === 'EAI_AGAIN' || (repeatable && code === 'ECONNRESET');

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Sends a request with bounded retries. Returns the last answer, whatever its status. */
export async function deliver(request: OutboundRequest, options: DeliveryOptions): Promise<OutboundResponse> {
  const { target, repeatable, transport = safeTransport, sleep = defaultSleep, random = Math.random, now = Date.now } = options;
  for (let attempt = 1; ; attempt++) {
    const isLast = attempt === MAX_ATTEMPTS;
    let delay: number | null;
    try {
      const response = await transport(request);
      if (isLast || !mayRetryStatus(response.status, repeatable)) return response;
      delay = retryDelay(attempt, parseRetryAfter(response.retryAfter, now()), random);
      if (delay === null) return response;
    } catch (error) {
      if (isLast || !mayRetryFailure(codeOf(error), repeatable)) throw describeFailure(error, target, repeatable);
      delay = retryDelay(attempt, null, random) ?? 0;
    }
    await sleep(delay);
  }
}

/** Message for a status outside 2xx that needs no service-specific explanation; null for others. */
export function commonStatusError(status: number, service: string): IntegrationError | null {
  if (status === 429) return new IntegrationError('unavailable', `${service} is limiting requests. Try again in a few minutes.`);
  if (status >= 500) return new IntegrationError('unavailable', `${service} is not available at the moment (status ${status})`);
  if (status >= 300 && status < 400) return new IntegrationError('config', `${service} answered with a redirect. Check the address.`);
  return null;
}
