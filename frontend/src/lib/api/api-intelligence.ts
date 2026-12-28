import { api } from '../api-client';

// Mirrors apps/api/src/validations/api-intelligence.validation.ts and the controller JSON.

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const ASSERTION_TYPES = ['status', 'header', 'body', 'responseTime'] as const;
export type AssertionType = (typeof ASSERTION_TYPES)[number];

export const ASSERTION_OPERATORS = ['equals', 'not_equals', 'contains', 'exists', 'greater_than', 'less_than', 'matches_schema'] as const;
export type AssertionOperator = (typeof ASSERTION_OPERATORS)[number];

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type AuthConfig =
  | { type: 'none' }
  | { type: 'bearer'; token: string }
  | { type: 'basic'; username: string; password: string }
  | { type: 'apiKey'; key: string; value: string; in: 'header' | 'query' };

export const ASSERTION_DATA_TYPES = ['string', 'number', 'boolean', 'null'] as const;
export type AssertionDataType = (typeof ASSERTION_DATA_TYPES)[number];

export interface Assertion {
  type: AssertionType;
  path?: string;
  operator: AssertionOperator;
  value?: string | number | boolean | null;
  /** Set by the server on save (except for `exists`); missing on rules saved before API-22. */
  dataType?: AssertionDataType;
  /** `matches_schema` only: type, required, properties, items, enum. */
  schema?: JsonValue;
}

export interface ApiCollection {
  id: string;
  name: string;
  description: string | null;
  projectId: string;
  _count?: { requests: number }; // list / detail only
  createdAt: string;
}

/** GET /api-collections/:id */
export interface ApiCollectionDetail extends ApiCollection {
  project: { id: string; name: string };
}

export interface ApiRequest {
  id: string;
  name: string;
  method: HttpMethod;
  endpoint: string;
  headers: Record<string, string> | null;
  queryParams: Record<string, string> | null;
  body: JsonValue; // null = no body
  auth: AuthConfig | null; // secrets are '********' for VIEWERs (server-side redaction)
  assertions: Assertion[] | null;
  /** Fields holding a literal credential (writers only). Never blocks saving. */
  warnings?: { field: string; message: string }[];
  sequenceNumber: number;
  collectionId: string;
  createdAt: string;
}

export interface CreateApiRequestData {
  name: string;
  method: HttpMethod;
  endpoint: string;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  body?: JsonValue;
  auth?: AuthConfig;
  assertions?: Assertion[];
}

/** PENDING is reserved for queued execution; the engine is synchronous today (PASSED/FAILED only). */
export type ApiExecutionStatus = 'PENDING' | 'PASSED' | 'FAILED';

/** Outcome of one assertion; `actual` is masked for VIEWERs. */
export interface AssertionResult {
  type: AssertionType;
  target: string;
  expected: string;
  actual: string;
  passed: boolean;
}

/** History entry: no response content (see getApiExecution). */
export interface ApiExecutionSummary {
  id: string;
  status: ApiExecutionStatus;
  responseTime: number;
  statusCode: number; // 0 = no response (network error, timeout, oversized)
  errorMessage: string | null;
  requestId: string;
  environmentId: string | null;
  environment?: { name: string } | null;
  createdAt: string;
}

export interface ApiExecution extends ApiExecutionSummary {
  responseBody: JsonValue;
  /** null: no response, or a run stored before headers were recorded. */
  responseHeaders?: Record<string, JsonValue> | null;
  assertionResults?: AssertionResult[] | null;
}

export interface CollectionRun {
  id: string;
  status: 'RUNNING' | 'PASSED' | 'FAILED';
  passedCount: number;
  failedCount: number;
  collectionId: string;
  environmentId: string | null;
  environment?: { name: string } | null;
  triggeredBy?: { id: string; firstName: string; lastName: string } | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface CollectionRunDetail extends CollectionRun {
  executions: (ApiExecutionSummary & {
    assertionResults: AssertionResult[] | null;
    request: { name: string; method: HttpMethod };
  })[];
}

export interface OpenApiPreview {
  title: string;
  description: string | null;
  serverUrl: string | null;
  variables: string[];
  warnings: string[];
  operations: { key: string; name: string; method: HttpMethod; endpoint: string; assertionCount: number; hasBody: boolean }[];
}

export type OpenApiDocument = Record<string, JsonValue>;

export interface Page<T> {
  items: T[];
  total: number;
}

const enc = encodeURIComponent;

export const getApiCollections = async (projectId: string): Promise<ApiCollection[]> => {
  const response = await api.get<ApiCollection[]>(`/projects/${enc(projectId)}/api-collections`);
  return response.data;
};

export const createApiCollection = async (
  projectId: string,
  data: { name: string; description?: string },
): Promise<ApiCollection> => {
  const response = await api.post<ApiCollection>(`/projects/${enc(projectId)}/api-collections`, data);
  return response.data;
};

export const getApiCollection = async (collectionId: string): Promise<ApiCollectionDetail> => {
  const response = await api.get<ApiCollectionDetail>(`/api-collections/${enc(collectionId)}`);
  return response.data;
};

export const updateApiCollection = async (
  collectionId: string,
  data: { name?: string; description?: string },
): Promise<ApiCollection> => (await api.patch<ApiCollection>(`/api-collections/${enc(collectionId)}`, data)).data;

export const deleteApiCollection = async (collectionId: string): Promise<void> => {
  await api.delete(`/api-collections/${enc(collectionId)}`);
};

export const getApiRequests = async (collectionId: string): Promise<ApiRequest[]> => {
  const response = await api.get<ApiRequest[]>(`/api-collections/${enc(collectionId)}/requests`);
  return response.data;
};

export const createApiRequest = async (collectionId: string, data: CreateApiRequestData): Promise<ApiRequest> => {
  const response = await api.post<ApiRequest>(`/api-collections/${enc(collectionId)}/requests`, data);
  return response.data;
};

export const updateApiRequest = async (requestId: string, data: CreateApiRequestData): Promise<ApiRequest> =>
  (await api.put<ApiRequest>(`/api-requests/${enc(requestId)}`, data)).data;

export const deleteApiRequest = async (requestId: string): Promise<void> => {
  await api.delete(`/api-requests/${enc(requestId)}`);
};

export const duplicateApiRequest = async (requestId: string): Promise<ApiRequest> =>
  (await api.post<ApiRequest>(`/api-requests/${enc(requestId)}/duplicate`)).data;

export const reorderApiRequests = async (collectionId: string, requestIds: string[]): Promise<void> => {
  await api.put(`/api-collections/${enc(collectionId)}/requests/order`, { requestIds });
};

async function getPage<T>(path: string, limit: number, offset: number): Promise<Page<T>> {
  const response = await api.get<T[]>(path, { params: { limit, offset } });
  return { items: response.data, total: Number(response.headers['x-total-count']) };
}

/** Newest first. */
export const getRequestExecutions = (requestId: string, limit: number, offset: number) =>
  getPage<ApiExecutionSummary>(`/api-requests/${enc(requestId)}/executions`, limit, offset);

/** Starts the run (202); poll getCollectionRun for its progress. */
export const startCollectionRun = async (
  collectionId: string,
  data: { environmentId?: string; stopOnFailure: boolean },
): Promise<CollectionRun & { requestCount: number }> =>
  (await api.post<CollectionRun & { requestCount: number }>(`/api-collections/${enc(collectionId)}/runs`, data)).data;

export const getCollectionRuns = (collectionId: string, limit: number, offset: number) =>
  getPage<CollectionRun>(`/api-collections/${enc(collectionId)}/runs`, limit, offset);

export const getCollectionRun = async (runId: string): Promise<CollectionRunDetail> =>
  (await api.get<CollectionRunDetail>(`/api-collection-runs/${enc(runId)}`)).data;

export const previewOpenApi = async (projectId: string, document: OpenApiDocument): Promise<OpenApiPreview> =>
  (await api.post<OpenApiPreview>(`/projects/${enc(projectId)}/api-collections/import/preview`, { document })).data;

export const importOpenApi = async (
  projectId: string,
  data: { document: OpenApiDocument; name: string; operations: string[] },
): Promise<ApiCollection> => (await api.post<ApiCollection>(`/projects/${enc(projectId)}/api-collections/import`, data)).data;

/** Runs the stored request server-side. {{baseUrl}} is resolved from the environment. */
export const executeApiRequest = async (requestId: string, data: { environmentId?: string }): Promise<ApiExecution> => {
  const response = await api.post<ApiExecution>(`/api-requests/${enc(requestId)}/execute`, data);
  return response.data;
};

export const getApiExecution = async (executionId: string): Promise<ApiExecution> => {
  const response = await api.get<ApiExecution>(`/api-executions/${enc(executionId)}`);
  return response.data;
};
