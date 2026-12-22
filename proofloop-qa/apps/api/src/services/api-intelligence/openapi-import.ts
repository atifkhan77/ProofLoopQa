import { createApiRequestSchema, HTTP_METHODS, type ApiRequestInput } from '../../validations/api-intelligence.validation';
import { JsonSchemaError, parseJsonSchema } from './json-schema';
import { createMasker } from './masking';
import { isRecord, OpenApiDocument, type JsonRecord } from './openapi-schema';

/** Converts an OpenAPI 3 JSON document to API requests. Pure: no network, no database. */
export const MAX_IMPORT_OPERATIONS = 300;
const MAX_NAME_LENGTH = 200;
/** One large example can be referenced by every operation: bounds the expanded result. */
const MAX_EXPANDED_BYTES = 5 * 1024 * 1024;
const UNSUPPORTED_METHODS = ['head', 'options', 'trace'];
/** OpenAPI ignores header parameters with these names; they come from the body and the security scheme. */
const RESERVED_HEADERS = new Set(['accept', 'content-type', 'authorization']);

export class OpenApiImportError extends Error {}

export interface ImportedOperation {
  /** Stable identity within the document: "GET /users/{id}". */
  key: string;
  request: ApiRequestInput;
}

export interface OpenApiImport {
  title: string;
  description: string | null;
  /** Absolute server URL to use as the environment's base URL, if the document has one. */
  serverUrl: string | null;
  /** Variables the requests refer to (besides baseUrl). */
  variables: string[];
  operations: ImportedOperation[];
  warnings: string[];
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Variable name for a parameter; {{baseUrl}} is reserved for the environment. */
function variableName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9_]/g, '_') || 'param';
  return safe.toLowerCase() === 'baseurl' ? `param_${safe}` : safe;
}
const reference = (name: string) => `{{${variableName(name)}}}`;

interface Parameter {
  name: string;
  in: string;
  required: boolean;
  value: string;
}

function toParameter(doc: OpenApiDocument, node: unknown): Parameter | null {
  const param = doc.resolve(node);
  if (!param || !text(param.name) || !text(param.in)) return null;
  const schema = doc.resolve(param.schema);
  const example = param.example ?? firstExample(doc, param.examples) ?? schema?.example ?? schema?.default;
  const scalar = ['string', 'number', 'boolean'].includes(typeof example) && example !== '';
  return {
    name: text(param.name),
    in: text(param.in),
    required: param.required === true || param.in === 'path',
    value: scalar ? String(example) : reference(text(param.name)),
  };
}

function firstExample(doc: OpenApiDocument, examples: unknown): unknown {
  return isRecord(examples) ? doc.resolve(Object.values(examples)[0])?.value : undefined;
}

/** Path-level parameters, overridden by the operation's own (same name and location). */
function parametersOf(doc: OpenApiDocument, pathItem: JsonRecord, operation: JsonRecord): Parameter[] {
  const merged = new Map<string, Parameter>();
  for (const list of [pathItem.parameters, operation.parameters]) {
    for (const node of Array.isArray(list) ? list : []) {
      const parameter = toParameter(doc, node);
      if (parameter) merged.set(`${parameter.in}:${parameter.name}`, parameter);
    }
  }
  return [...merged.values()];
}

const encodeUnlessReference = (value: string) => (value.startsWith('{{') ? value : encodeURIComponent(value));

function endpointFor(path: string, prefix: string, parameters: Parameter[]): string {
  const values = new Map(parameters.filter((p) => p.in === 'path').map((p) => [p.name, p.value]));
  const filled = path.replace(/\{([^{}]+)\}/g, (_match, name: string) => encodeUnlessReference(values.get(name) ?? reference(name)));
  return `{{baseUrl}}${prefix}${filled}`;
}

/** Required parameters only: an optional filter with a made-up value would change the result. */
const requiredIn = (parameters: Parameter[], location: string) =>
  Object.fromEntries(parameters.filter((p) => p.in === location && p.required).map((p) => [p.name, p.value]));

const isJsonMedia = (type: string) => type.length <= 200 && /^application\/(json|[\w.+-]+\+json)\s*(;|$)/i.test(type);

function jsonContent(doc: OpenApiDocument, container: JsonRecord | null): { type: string; media: JsonRecord } | null {
  const entry = Object.entries(isRecord(container?.content) ? container.content : {}).find(([type]) => isJsonMedia(type));
  const media = entry && doc.resolve(entry[1]);
  return entry && media ? { type: entry[0], media } : null;
}

function bodyFor(doc: OpenApiDocument, operation: JsonRecord, key: string): { type: string; value: unknown } | null {
  if (operation.requestBody === undefined) return null;
  const requestBody = doc.resolve(operation.requestBody);
  const json = jsonContent(doc, requestBody);
  if (!json) {
    doc.warnings.add(`${key}: the request body is not JSON and was left out`);
    return null;
  }
  const value = json.media.example ?? firstExample(doc, json.media.examples) ?? doc.sample(json.media.schema);
  return { type: json.type, value };
}

/** First security requirement of the operation (or of the document) as a {{VARIABLE}} based auth config. */
function authFor(doc: OpenApiDocument, operation: JsonRecord, key: string): ApiRequestInput['auth'] {
  const security = operation.security ?? doc.root.security;
  const requirement: unknown = Array.isArray(security) ? security[0] : undefined;
  const schemeName = isRecord(requirement) ? Object.keys(requirement)[0] : undefined;
  if (!schemeName) return { type: 'none' };

  const components = isRecord(doc.root.components) ? doc.root.components : {};
  const schemes = isRecord(components.securitySchemes) ? components.securitySchemes : {};
  const scheme = Object.hasOwn(schemes, schemeName) ? doc.resolve(schemes[schemeName]) : null;
  if (scheme?.type === 'http' && text(scheme.scheme).toLowerCase() === 'basic') {
    return { type: 'basic', username: '{{API_USERNAME}}', password: '{{API_PASSWORD}}' };
  }
  if ((scheme?.type === 'http' && text(scheme.scheme).toLowerCase() === 'bearer') || scheme?.type === 'oauth2' || scheme?.type === 'openIdConnect') {
    return { type: 'bearer', token: '{{API_TOKEN}}' };
  }
  if (scheme?.type === 'apiKey' && text(scheme.name) && (scheme.in === 'header' || scheme.in === 'query')) {
    return { type: 'apiKey', key: text(scheme.name), value: '{{API_KEY}}', in: scheme.in };
  }
  doc.warnings.add(`${key}: security scheme "${schemeName}" is not supported and was left out`);
  return { type: 'none' };
}

type AssertionInput = NonNullable<ApiRequestInput['assertions']>[number];

function schemaAssertion(doc: OpenApiDocument, response: JsonRecord | null, key: string): AssertionInput[] {
  const json = jsonContent(doc, response);
  if (!json || json.media.schema === undefined) return [];
  try {
    const schema = parseJsonSchema(doc.toSubset(json.media.schema));
    return Object.keys(schema).length > 0 ? [{ type: 'body', path: '$', operator: 'matches_schema', schema }] : [];
  } catch (error) {
    if (!(error instanceof JsonSchemaError)) throw error;
    doc.warnings.add(`${key}: the response schema is too large for an assertion`);
    return [];
  }
}

/** Checks for the documented success response. Without one there is nothing to assert. */
function assertionsFor(doc: OpenApiDocument, operation: JsonRecord, key: string): AssertionInput[] {
  const responses = isRecord(operation.responses) ? operation.responses : {};
  const code = Object.keys(responses).sort().find((c) => /^2(\d\d|XX)$/i.test(c));
  if (!code) return [];
  const status: AssertionInput[] = /^\d+$/.test(code)
    ? [{ type: 'status', operator: 'equals', dataType: 'number', value: Number(code) }]
    : [
        { type: 'status', operator: 'greater_than', dataType: 'number', value: 199 },
        { type: 'status', operator: 'less_than', dataType: 'number', value: 300 },
      ];
  return [...status, ...schemaAssertion(doc, doc.resolve(responses[code]), key)];
}

function toOperation(doc: OpenApiDocument, prefix: string, path: string, method: string, pathItem: JsonRecord, operation: JsonRecord): ImportedOperation {
  const key = `${method} ${path}`;
  const parameters = parametersOf(doc, pathItem, operation);
  if (parameters.some((p) => p.in === 'cookie' && p.required)) doc.warnings.add(`${key}: cookie parameters were left out`);
  const headers = Object.fromEntries(Object.entries(requiredIn(parameters, 'header')).filter(([name]) => !RESERVED_HEADERS.has(name.toLowerCase())));
  const body = bodyFor(doc, operation, key);
  const request = createApiRequestSchema.parse({
    name: (text(operation.summary) || text(operation.operationId) || key).slice(0, MAX_NAME_LENGTH),
    method,
    endpoint: endpointFor(path, prefix, parameters),
    headers: body ? { 'Content-Type': body.type, ...headers } : headers,
    queryParams: requiredIn(parameters, 'query'),
    ...(body ? { body: body.value } : {}),
    auth: authFor(doc, operation, key),
    assertions: assertionsFor(doc, operation, key),
  });
  return { key, request };
}

/** Absolute server URL -> base URL of the environment; relative one -> prefix of every path. */
function serverOf(doc: OpenApiDocument): { serverUrl: string | null; prefix: string } {
  const servers = doc.root.servers;
  const url = Array.isArray(servers) && isRecord(servers[0]) ? text(servers[0].url).slice(0, 2048).replace(/\/+$/, '') : '';
  if (/^https?:\/\/[^{}]+$/i.test(url)) return { serverUrl: url, prefix: '' };
  if (url.startsWith('/') && !/[{}]/.test(url)) return { serverUrl: null, prefix: url };
  if (url) doc.warnings.add(`Server URL ${url.slice(0, 200)} cannot be used as a base URL`);
  return { serverUrl: null, prefix: '' };
}

function collectOperations(doc: OpenApiDocument, prefix: string, paths: JsonRecord): ImportedOperation[] {
  const operations: ImportedOperation[] = [];
  let expandedBytes = 0;
  for (const [path, node] of Object.entries(paths)) {
    const pathItem = path.startsWith('/') ? doc.resolve(node) : null;
    if (!pathItem) continue;
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method.toLowerCase()];
      if (!isRecord(operation)) continue;
      if (operations.length >= MAX_IMPORT_OPERATIONS) {
        throw new OpenApiImportError(`The document has more than ${MAX_IMPORT_OPERATIONS} operations. Split it and import the parts.`);
      }
      const converted = toOperation(doc, prefix, path, method, pathItem, operation);
      expandedBytes += JSON.stringify(converted).length;
      if (expandedBytes > MAX_EXPANDED_BYTES) {
        throw new OpenApiImportError('The document is too large once its references are expanded. Split it and import the parts.');
      }
      operations.push(converted);
    }
    for (const method of UNSUPPORTED_METHODS) {
      if (pathItem[method]) doc.warnings.add(`${method.toUpperCase()} ${path} was left out: method not supported`);
    }
  }
  return operations;
}

function usedVariables(operations: ImportedOperation[]): string[] {
  const names = [...JSON.stringify(operations.map((o) => o.request)).matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map((m) => m[1]);
  return [...new Set(names)].filter((name) => name !== 'baseUrl').sort();
}

export function parseOpenApi(input: JsonRecord): OpenApiImport {
  // Same clean-up as for responses: bounds the nesting and drops characters Postgres rejects.
  const root = createMasker([]).json(input) as JsonRecord;
  if (text(root.swagger)) throw new OpenApiImportError('Swagger 2.0 is not supported. Convert the document to OpenAPI 3 first.');
  if (!/^3\.\d+/.test(text(root.openapi))) throw new OpenApiImportError('Not an OpenAPI 3 document: the "openapi" field must start with "3."');
  if (!isRecord(root.paths)) throw new OpenApiImportError('The document has no "paths"');

  const doc = new OpenApiDocument(root);
  const { serverUrl, prefix } = serverOf(doc);
  const operations = collectOperations(doc, prefix, root.paths);
  if (operations.length === 0) throw new OpenApiImportError('The document contains no GET, POST, PUT, PATCH or DELETE operations');

  const info = isRecord(root.info) ? root.info : {};
  return {
    title: text(info.title).slice(0, MAX_NAME_LENGTH) || 'Imported API',
    description: text(info.description).slice(0, 1000) || null,
    serverUrl,
    variables: usedVariables(operations),
    operations,
    warnings: [...doc.warnings],
  };
}
