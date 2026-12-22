import { z } from 'zod';
import {
  HTTP_METHODS,
  ASSERTION_TYPES,
  ASSERTION_OPERATORS,
  ASSERTION_DATA_TYPES,
  type ApiRequest,
  type Assertion,
  type AssertionDataType,
  type AuthConfig,
  type CreateApiRequestData,
  type JsonValue,
} from '@/lib/api/api-intelligence';

function isJsonObject(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

const kvRow = z.object({ key: z.string(), value: z.string() });

const NUMERIC_TYPES = ['status', 'responseTime'];
const NUMERIC_OPERATORS = ['greater_than', 'less_than'];
const needsNumber = (type: string, operator: string) => NUMERIC_TYPES.includes(type) || NUMERIC_OPERATORS.includes(operator);
export const needsPath = (type: string) => type === 'header' || type === 'body';

/**
 * Value type actually used (mirrors the API, API-22): status/responseTime and numeric
 * comparisons are numbers, `contains` is text; otherwise the user's choice.
 */
export const effectiveType = (row: { type: string; operator: string; dataType?: AssertionDataType }): AssertionDataType =>
  needsNumber(row.type, row.operator) ? 'number' : row.operator === 'contains' ? 'string' : (row.dataType ?? 'string');
export const typeIsFixed = (row: { type: string; operator: string }) => needsNumber(row.type, row.operator) || row.operator === 'contains';

/** Mirrors apps/api/src/validations/api-intelligence.validation.ts. */
export const formSchema = z.object({
  name: z.string().trim().min(1, 'Request name is required'),
  method: z.enum(HTTP_METHODS),
  endpoint: z.string().trim().min(1, 'Endpoint URL is required'),
  headers: z.array(kvRow),
  queryParams: z.array(kvRow),
  auth: z
    .object({
      type: z.enum(['none', 'bearer', 'basic', 'apiKey']),
      token: z.string(),
      username: z.string(),
      password: z.string(),
      key: z.string(),
      value: z.string(),
      in: z.enum(['header', 'query']),
    })
    .superRefine((a, ctx) => {
      const required = (field: 'token' | 'username' | 'key' | 'value', message: string) => {
        if (!a[field].trim()) ctx.addIssue({ code: 'custom', path: [field], message });
      };
      if (a.type === 'bearer') required('token', 'Bearer token is required');
      if (a.type === 'basic') required('username', 'Username is required');
      if (a.type === 'apiKey') {
        required('key', 'API key name is required');
        required('value', 'API key value is required');
      }
    }),
  bodyStr: z.string().refine((s) => {
    if (!s.trim()) return true;
    try {
      JSON.parse(s);
      return true;
    } catch {
      return false;
    }
  }, 'Body must be valid JSON'),
  assertions: z.array(
    z
      .object({
        type: z.enum(ASSERTION_TYPES),
        path: z.string(),
        operator: z.enum(ASSERTION_OPERATORS),
        // Optional: not rendered (a display-only select is shown) when the API fixes the type.
        dataType: z.enum(ASSERTION_DATA_TYPES).optional(),
        value: z.string(), // matches_schema: the schema as JSON text
      })
      .superRefine((a, ctx) => {
        if (needsPath(a.type) && !a.path.trim()) {
          ctx.addIssue({ code: 'custom', path: ['path'], message: a.type === 'body' ? 'JSONPath is required' : 'Header name is required' });
        }
        if (a.operator === 'exists') return;
        if (a.operator === 'matches_schema') {
          if (a.type !== 'body') ctx.addIssue({ code: 'custom', path: ['value'], message: 'A JSON Schema can only check the JSON body' });
          else if (!isJsonObject(a.value)) ctx.addIssue({ code: 'custom', path: ['value'], message: 'JSON Schema must be a JSON object' });
          return;
        }
        const dataType = effectiveType(a);
        if (dataType === 'null') return; // no value needed
        if (!a.value.trim()) {
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'Value is required' });
        } else if (dataType === 'number' && !Number.isFinite(Number(a.value))) {
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'Value must be a number' });
        } else if (dataType === 'boolean' && !/^(true|false)$/i.test(a.value.trim())) {
          ctx.addIssue({ code: 'custom', path: ['value'], message: 'Value must be true or false' });
        }
      }),
  ),
});

export type FormValues = z.infer<typeof formSchema>;

const DEFAULT_VALUES: FormValues = {
  name: '',
  method: 'GET',
  endpoint: '',
  headers: [{ key: '', value: '' }],
  queryParams: [{ key: '', value: '' }],
  auth: { type: 'none', token: '', username: '', password: '', key: '', value: '', in: 'header' },
  bodyStr: '',
  assertions: [{ type: 'status', operator: 'equals', value: '200', path: '', dataType: 'number' }],
};

// ---------- UI rows -> API payload ----------

const rowsToRecord = (rows: { key: string; value: string }[]) =>
  Object.fromEntries(rows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value.trim()]));

function toAuth(a: FormValues['auth']): AuthConfig | undefined {
  switch (a.type) {
    case 'bearer':
      return { type: 'bearer', token: a.token.trim() };
    case 'basic':
      return { type: 'basic', username: a.username.trim(), password: a.password };
    case 'apiKey':
      return { type: 'apiKey', key: a.key.trim(), value: a.value.trim(), in: a.in };
    default:
      return undefined; // server default { type: 'none' }
  }
}

function typedValue(value: string, dataType: AssertionDataType): string | number | boolean | null {
  if (dataType === 'number') return Number(value);
  if (dataType === 'boolean') return value.trim().toLowerCase() === 'true';
  if (dataType === 'null') return null;
  return value;
}

// Every row is kept (the user removes rows explicitly). `exists` has no value; path only for header/body.
function toAssertion(a: FormValues['assertions'][number]): Assertion {
  const base = { type: a.type, operator: a.operator, ...(needsPath(a.type) ? { path: a.path.trim() } : {}) };
  if (a.operator === 'exists') return base;
  if (a.operator === 'matches_schema') return { ...base, schema: JSON.parse(a.value) as JsonValue };
  const dataType = effectiveType(a);
  return { ...base, dataType, value: typedValue(a.value, dataType) };
}

export function toPayload(data: FormValues): CreateApiRequestData {
  return {
    name: data.name,
    method: data.method,
    endpoint: data.endpoint,
    headers: rowsToRecord(data.headers),
    queryParams: rowsToRecord(data.queryParams),
    ...(data.bodyStr.trim() ? { body: JSON.parse(data.bodyStr) as JsonValue } : {}),
    auth: toAuth(data.auth),
    assertions: data.assertions.map(toAssertion),
  };
}

// ---------- Stored request -> UI rows ----------

const recordToRows = (record: Record<string, string> | null) => {
  const rows = Object.entries(record ?? {}).map(([key, value]) => ({ key, value }));
  return rows.length > 0 ? rows : [{ key: '', value: '' }];
};

/** Rules saved before API-22 have no dataType: infer it like the API does. */
function inferDataType(value: Assertion['value']): AssertionDataType {
  if (value === null) return 'null';
  if (typeof value === 'number') return 'number';
  return typeof value === 'boolean' ? 'boolean' : 'string';
}

const toAssertionRow = (a: Assertion): FormValues['assertions'][number] => ({
  type: a.type,
  path: a.path ?? '',
  operator: a.operator,
  dataType: a.dataType ?? inferDataType(a.value),
  value: a.operator === 'matches_schema' ? JSON.stringify(a.schema, null, 2) : String(a.value ?? ''),
});

export function toFormValues(request?: ApiRequest): FormValues {
  if (!request) return DEFAULT_VALUES;
  return {
    name: request.name,
    method: request.method,
    endpoint: request.endpoint,
    headers: recordToRows(request.headers),
    queryParams: recordToRows(request.queryParams),
    auth: { ...DEFAULT_VALUES.auth, ...request.auth },
    bodyStr: request.body === null ? '' : JSON.stringify(request.body, null, 2),
    assertions: (request.assertions ?? []).map(toAssertionRow),
  };
}
