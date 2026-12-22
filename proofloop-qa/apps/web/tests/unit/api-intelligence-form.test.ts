import { describe, expect, it } from 'vitest';
import type { ApiRequest } from '@/lib/api/api-intelligence';
import { formSchema, toFormValues, toPayload } from '@/components/api-intelligence/request-form-model';

const stored: ApiRequest = {
  id: 'r1',
  name: 'Create user',
  method: 'POST',
  endpoint: '{{baseUrl}}/users',
  headers: { 'X-A': '1' },
  queryParams: { page: '2' },
  body: { active: false },
  auth: { type: 'apiKey', key: 'X-Key', value: '{{API_KEY}}', in: 'query' },
  assertions: [
    { type: 'status', operator: 'equals', value: 201, dataType: 'number' },
    { type: 'body', path: '$.a', operator: 'equals', value: null, dataType: 'null' },
    { type: 'body', path: '$.b', operator: 'equals', value: false, dataType: 'boolean' },
    { type: 'header', path: 'x-id', operator: 'exists' },
    { type: 'body', path: '$', operator: 'matches_schema', schema: { type: 'object' } },
  ],
  sequenceNumber: 1,
  collectionId: 'c1',
  createdAt: '2026-01-01T00:00:00Z',
};

describe('request form model', () => {
  it('storedRequest_openedAndSavedUnchanged_keepsItsContent', () => {
    const payload = toPayload(formSchema.parse(toFormValues(stored)));
    const { name, method, endpoint, headers, queryParams, body, auth, assertions } = stored;
    expect(payload).toEqual({ name, method, endpoint, headers, queryParams, body, auth, assertions });
  });

  it.each([0, false, '', []])('falsyBody_%j_survivesEditing', (body) => {
    expect(toPayload(toFormValues({ ...stored, body })).body).toEqual(body);
  });

  it('noBody_staysAbsent', () => {
    expect(toPayload(toFormValues({ ...stored, body: null }))).not.toHaveProperty('body');
  });

  it('ruleWithoutDataType_keepsItsValueType', () => {
    const legacy = toFormValues({ ...stored, assertions: [{ type: 'body', path: '$.n', operator: 'equals', value: 3 }] });
    expect(toPayload(legacy).assertions).toEqual([{ type: 'body', path: '$.n', operator: 'equals', value: 3, dataType: 'number' }]);
  });
});
