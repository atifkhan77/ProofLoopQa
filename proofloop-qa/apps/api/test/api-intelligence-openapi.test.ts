import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_OPERATIONS, parseOpenApi } from '../src/services/api-intelligence/openapi-import';

const ok = { responses: { 200: { description: 'ok' } } };
const document = (overrides: Record<string, unknown>) => ({ openapi: '3.0.3', info: { title: 'Shop' }, paths: { '/x': { get: ok } }, ...overrides });
const requestsOf = (overrides: Record<string, unknown>) => parseOpenApi(document(overrides)).operations.map((o) => o.request);

const shop = {
  servers: [{ url: 'https://api.shop.example/v1/' }],
  security: [{ bearer: [] }],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' }, key: { type: 'apiKey', in: 'header', name: 'X-Key' } },
    schemas: {
      User: {
        type: 'object',
        required: ['id', 'email', 'password'],
        properties: {
          id: { type: 'integer', readOnly: true },
          email: { type: 'string', format: 'email', maxLength: 200 },
          password: { type: 'string', writeOnly: true },
          manager: { $ref: '#/components/schemas/User' },
          nick: { type: 'string', nullable: true },
        },
      },
    },
  },
  paths: {
    '/users/{user-id}': {
      parameters: [{ name: 'user-id', in: 'path', required: true, schema: { type: 'string' } }],
      get: {
        summary: 'Get user',
        parameters: [
          { name: 'fields', in: 'query', required: true, example: 'all' },
          { name: 'verbose', in: 'query' },
          { name: 'X-Tenant', in: 'header', required: true },
        ],
        responses: { 404: {}, 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } } },
      },
    },
    '/users': {
      post: {
        operationId: 'createUser',
        security: [{ key: [] }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } },
        responses: { '2XX': {} },
      },
      head: {},
    },
  },
};

describe('parseOpenApi', () => {
  it('typicalDocument_isConvertedToRequests', () => {
    const result = parseOpenApi(document(shop));
    const [get, post] = result.operations;

    expect(result).toMatchObject({ title: 'Shop', serverUrl: 'https://api.shop.example/v1' });
    expect(result.variables).toEqual(['API_KEY', 'API_TOKEN', 'X_Tenant', 'user_id']);
    expect(result.warnings).toEqual(['HEAD /users was left out: method not supported']);
    expect(get).toMatchObject({
      key: 'GET /users/{user-id}',
      request: {
        name: 'Get user',
        endpoint: '{{baseUrl}}/users/{{user_id}}',
        queryParams: { fields: 'all' },
        headers: { 'X-Tenant': '{{X_Tenant}}' },
        auth: { type: 'bearer', token: '{{API_TOKEN}}' },
      },
    });
    expect(post.request).toMatchObject({
      name: 'createUser',
      headers: { 'Content-Type': 'application/json' },
      auth: { type: 'apiKey', key: 'X-Key', value: '{{API_KEY}}', in: 'header' },
      assertions: [
        { type: 'status', operator: 'greater_than', value: 199 },
        { type: 'status', operator: 'less_than', value: 300 },
      ],
    });
    expect(post.request.body).toMatchObject({ email: 'user@example.com', password: 'string' });
    expect(post.request.body).not.toHaveProperty('id'); // read-only
  });

  it('responseSchema_becomesSubsetAssertion_withoutUnsupportedOrWriteOnlyParts', () => {
    const [get] = parseOpenApi(document(shop)).operations;
    const rule = get.request.assertions?.[1] as { operator: string; schema: Record<string, unknown> };
    expect(rule.operator).toBe('matches_schema');
    expect(rule.schema.required).toEqual(['id', 'email']);
    expect(rule.schema.properties).toMatchObject({ email: { type: 'string' }, nick: { type: ['string', 'null'] } });
    expect(rule.schema.properties).not.toHaveProperty('password');
  });

  it('remoteRef_isNotLoaded_andReported', () => {
    const { warnings, operations } = parseOpenApi(
      document({ paths: { '/a': { post: { ...ok, requestBody: { $ref: 'https://evil.example/body.json' } } } } }),
    );
    expect(warnings).toContain('External reference https://evil.example/body.json was not loaded');
    expect(operations[0].request.body).toBeUndefined();
  });

  it('selfReferencingRef_terminates', () => {
    const { warnings } = parseOpenApi(
      document({
        components: { schemas: { A: { $ref: '#/components/schemas/B' }, B: { $ref: '#/components/schemas/A' } } },
        paths: { '/a': { post: { ...ok, requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/A' } } } } } } },
      }),
    );
    expect(warnings).toContain('A reference points to itself');
  });

  it('exponentialRefs_areCutByTheNodeBudget', () => {
    const wide = (next: string) => ({
      type: 'object',
      properties: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}`, { $ref: `#/components/schemas/${next}` }])),
    });
    const schemas = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`S${i}`, wide(`S${i + 1}`)]));
    const result = parseOpenApi(
      document({
        components: { schemas: { ...schemas, S10: { type: 'string' } } },
        paths: { '/a': { post: { ...ok, requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/S0' } } } } } } },
      }),
    );
    expect(result.warnings).toContain('The document is very large; some examples and schemas were shortened');
  });

  it('hugeSharedExample_referencedByManyOperations_isRejected', () => {
    const operation = { ...ok, requestBody: { $ref: '#/components/requestBodies/Big' } };
    const paths = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`/p${i}`, { post: operation }]));
    const components = { requestBodies: { Big: { content: { 'application/json': { example: 'x'.repeat(500_000) } } } } };
    expect(() => parseOpenApi(document({ paths, components }))).toThrow('too large once its references are expanded');
  });

  it('prototypePointers_areNotResolved', () => {
    const { warnings } = parseOpenApi(document({ paths: { '/a': { get: { ...ok, parameters: [{ $ref: '#/constructor' }] } } } }));
    expect(warnings).toContain('Reference #/constructor does not exist');
  });

  it('relativeServer_prefixesThePaths', () => {
    expect(requestsOf({ servers: [{ url: '/api/v2/' }] })[0].endpoint).toBe('{{baseUrl}}/api/v2/x');
  });

  it('parameterNamedBaseUrl_doesNotShadowTheReservedVariable', () => {
    expect(requestsOf({ paths: { '/{baseUrl}': { get: ok } } })[0].endpoint).toBe('{{baseUrl}}/{{param_baseUrl}}');
  });

  it.each([
    [{ openapi: undefined, swagger: '2.0' }, 'Swagger 2.0 is not supported'],
    [{ openapi: '4.0' }, 'Not an OpenAPI 3 document'],
    [{ paths: undefined }, 'The document has no "paths"'],
    [{ paths: {} }, 'contains no GET, POST'],
    [
      { paths: Object.fromEntries(Array.from({ length: MAX_IMPORT_OPERATIONS + 1 }, (_, i) => [`/p${i}`, { get: ok }])) },
      `more than ${MAX_IMPORT_OPERATIONS} operations`,
    ],
  ])('invalidDocument_%#_isRejectedWithReason', (overrides, message) => {
    expect(() => parseOpenApi(document(overrides))).toThrow(message);
  });
});
