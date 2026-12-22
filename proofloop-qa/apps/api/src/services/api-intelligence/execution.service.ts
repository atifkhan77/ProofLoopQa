import axios, { type AxiosResponse } from 'axios';
import { Prisma, type ApiRequest } from '@proofloop/prisma';
import { prisma } from '../../db';
import { describeResult, evaluateAllAssertions, type AssertionResult } from '../../utils/assertions';
import { redactByName } from '../../utils/redact';
import { assertSafeUrl, checkRedirect, InvalidEndpointError, isSsrfError, safeAgents, SsrfBlockedError } from '../../utils/ssrf-guard';
import { referencedNames, resolveRequest, type RequestParts, type ResolvedRequest } from '../../utils/variables';
import type { Assertion, AuthConfig } from '../../validations/api-intelligence.validation';
import { decryptVariables, type StoredVariable } from './environment-secrets';
import { createMasker, type Masker } from './masking';

const TIMEOUT_MS = 10_000;
/** `timeout` stops waiting for a response; this also ends one that arrives a few bytes at a time. */
const TOTAL_DEADLINE_MS = 15_000;
/** Responses are held in memory and stored in Postgres: cap them. */
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;
const DNS_NOT_FOUND = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_NODATA']);

export interface RunEnvironment {
  id: string;
  name: string;
  baseUrl: string | null;
  variables: StoredVariable[];
}

export interface ExecutionRecord {
  status: 'PASSED' | 'FAILED';
  responseTime: number;
  statusCode: number;
  responseBody: unknown;
  responseHeaders: unknown;
  assertionResults: AssertionResult[];
  errorMessage: string | null;
}

/** `rejected`: refused before (or instead of) contacting the target; nothing was measured. */
export type ExecutionOutcome =
  | { kind: 'rejected'; status: 400 | 403; message: string }
  | { kind: 'completed'; record: ExecutionRecord };

/** The environment must belong to the request's PROJECT, not just the organization (API-33). */
export const findRunEnvironment = (environmentId: string, projectId: string): Promise<RunEnvironment | null> =>
  prisma.projectEnvironment.findFirst({
    where: { id: environmentId, projectId },
    select: { id: true, name: true, baseUrl: true, variables: { select: { key: true, value: true, isSecret: true } } },
  });

const toParts = (request: ApiRequest): RequestParts => ({
  endpoint: request.endpoint,
  headers: (request.headers as Record<string, string> | null) ?? {},
  queryParams: (request.queryParams as Record<string, string> | null) ?? {},
  auth: request.auth as Record<string, unknown> | null,
  body: request.body,
});

const basicCredentials = (auth: { username: string; password: string }): string =>
  Buffer.from(`${auth.username}:${auth.password}`).toString('base64');

interface PreparedRequest {
  url: URL;
  resolved: ResolvedRequest;
  masker: Masker;
}

/** Resolves {{KEY}} everywhere, then checks the FINAL URL (SSRF layer 1). */
async function prepare(request: ApiRequest, environment: RunEnvironment | null): Promise<PreparedRequest> {
  const parts = toParts(request);
  const variables = environment ? decryptVariables(environment.variables, referencedNames(parts)) : [];
  const resolved = resolveRequest(parts, environment && { ...environment, variables });

  // All secrets of the environment, not only the ones used here: a server can return a value that
  // an earlier request sent to it.
  const secrets = variables.filter((v) => v.isSecret).map((v) => v.value);
  const auth = resolved.auth as AuthConfig | null;
  if (resolved.usesSecrets && auth?.type === 'basic') secrets.push(basicCredentials(auth));
  return { url: await assertSafeUrl(resolved.endpoint), resolved, masker: createMasker(secrets) };
}

function toRejection(error: unknown): ExecutionOutcome {
  if (error instanceof InvalidEndpointError) return { kind: 'rejected', status: 400, message: error.message };
  if (error instanceof SsrfBlockedError) return { kind: 'rejected', status: 403, message: error.message };
  if (DNS_NOT_FOUND.has((error as NodeJS.ErrnoException).code ?? '')) {
    return { kind: 'rejected', status: 400, message: 'Endpoint host not found' };
  }
  throw error;
}

function withAuth(resolved: ResolvedRequest): { headers: Record<string, string>; params: Record<string, string> } {
  const headers = { ...resolved.headers };
  const params = { ...resolved.queryParams };
  const auth = resolved.auth as AuthConfig | null;
  if (auth?.type === 'bearer') headers['Authorization'] = `Bearer ${auth.token}`;
  else if (auth?.type === 'basic') headers['Authorization'] = `Basic ${basicCredentials(auth)}`;
  else if (auth?.type === 'apiKey') (auth.in === 'query' ? params : headers)[auth.key] = auth.value;
  return { headers, params };
}

/** SSRF layers 2 and 3 apply to every connection and redirect hop. */
const send = (method: string, { url, resolved }: PreparedRequest): Promise<AxiosResponse> =>
  axios.request({
    method,
    url: url.toString(),
    ...withAuth(resolved),
    data: resolved.body ?? undefined,
    timeout: TIMEOUT_MS,
    signal: AbortSignal.timeout(TOTAL_DEADLINE_MS),
    maxContentLength: MAX_RESPONSE_BYTES,
    // With secrets, never follow redirects: the trusted host could forward custom headers
    // (e.g. X-API-Key) to another host. The 3xx is returned as the result instead.
    maxRedirects: resolved.usesSecrets ? 0 : MAX_REDIRECTS,
    beforeRedirect: checkRedirect,
    ...safeAgents,
    proxy: false, // ignore HTTP(S)_PROXY env vars: they would bypass the agents' DNS check
    validateStatus: () => true, // 4xx/5xx are results to assert on, not errors
  });

/**
 * Assertions see the MASKED response. Evaluated on the raw one, `contains "a"`, `contains "ab"`, …
 * would let an editor read a secret character by character from pass/fail results.
 */
function toRecord(request: ApiRequest, response: AxiosResponse, masker: Masker, responseTime: number): ExecutionRecord {
  const headers = masker.json({ ...response.headers }) as Record<string, unknown>;
  const data = masker.json(response.data);
  const assertionResults = evaluateAllAssertions(request.assertions as Assertion[] | null, {
    status: response.status,
    headers,
    data,
    responseTime,
  });
  const failed = assertionResults.find((r) => !r.passed);
  return {
    status: failed ? 'FAILED' : 'PASSED',
    responseTime,
    statusCode: response.status,
    responseBody: data,
    responseHeaders: redactByName(headers),
    assertionResults,
    errorMessage: failed ? describeResult(failed) : null,
  };
}

/** A request that got no usable response: network error, timeout or oversized body. */
export const failureRecord = (errorMessage: string, responseTime = 0): ExecutionRecord => ({
  status: 'FAILED',
  responseTime,
  statusCode: 0,
  responseBody: null,
  responseHeaders: null,
  assertionResults: [],
  errorMessage,
});

function toFailure(error: unknown, masker: Masker, responseTime: number): ExecutionOutcome {
  const { message } = error as Error;
  if (isSsrfError(error)) {
    const text = message.startsWith('SSRF Blocked') ? message : 'SSRF Blocked: request was redirected or resolved to a non-public address';
    return { kind: 'rejected', status: 403, message: masker.text(text) };
  }
  const reason = axios.isCancel(error) ? `Response not completed within ${TOTAL_DEADLINE_MS / 1000} seconds` : message;
  return { kind: 'completed', record: failureRecord(masker.text(reason), responseTime) };
}

/** Runs one stored request. The stored JSON is never mutated and nothing is written here. */
export async function executeRequest(request: ApiRequest, environment: RunEnvironment | null): Promise<ExecutionOutcome> {
  let prepared: PreparedRequest;
  try {
    prepared = await prepare(request, environment);
  } catch (error) {
    return toRejection(error);
  }

  const startTime = performance.now();
  const elapsed = () => Math.round(performance.now() - startTime);
  let response: AxiosResponse;
  try {
    response = await send(request.method, prepared);
  } catch (error) {
    return toFailure(error, prepared.masker, elapsed());
  }
  return { kind: 'completed', record: toRecord(request, response, prepared.masker, elapsed()) };
}

/** JSON null and "no value" are both SQL NULL; 0, false and "" are stored as they are. */
const toJsonColumn = (value: unknown) =>
  value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue);

export const toExecutionData = (requestId: string, environmentId: string | null, record: ExecutionRecord) => ({
  status: record.status,
  responseTime: record.responseTime,
  statusCode: record.statusCode,
  errorMessage: record.errorMessage,
  responseBody: toJsonColumn(record.responseBody),
  responseHeaders: toJsonColumn(record.responseHeaders),
  assertionResults: record.assertionResults as unknown as Prisma.InputJsonValue,
  requestId,
  environmentId,
});
