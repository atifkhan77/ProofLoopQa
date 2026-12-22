import { isSensitiveName } from '../../utils/redact';

export interface CredentialWarning {
  field: string;
  message: string;
}

const REFERENCE = /\{\{\s*[A-Za-z0-9_]+\s*\}\}/;
const isRaw = (value: unknown): boolean => typeof value === 'string' && value !== '' && !REFERENCE.test(value);

const warning = (field: string): CredentialWarning => ({
  field,
  message: `${field} contains a credential in plain text. Store it as a secret environment variable and use a {{VARIABLE}} reference.`,
});

interface CredentialCarrier {
  endpoint: string;
  headers?: unknown;
  queryParams?: unknown;
  auth?: unknown;
}

const entries = (value: unknown): [string, unknown][] =>
  typeof value === 'object' && value !== null ? Object.entries(value) : [];

function endpointFields(endpoint: string): string[] {
  const fields: string[] = [];
  const userInfo = /^[a-z][a-z0-9+.-]*:\/\/([^/?#@]*)@/i.exec(endpoint)?.[1];
  if (userInfo && isRaw(userInfo)) fields.push('Endpoint user info');
  const query = endpoint.split('#')[0].split('?').slice(1).join('?');
  for (const [name, value] of new URLSearchParams(query)) {
    if (isSensitiveName(name) && isRaw(value)) fields.push(`Endpoint parameter ${name}`);
  }
  return fields;
}

/** Fields holding a literal credential instead of a reference (API-05). Never includes the value. */
export function findRawCredentials(request: CredentialCarrier): CredentialWarning[] {
  const secretAuthFields = new Set(['token', 'password', 'value']);
  const named = (prefix: string, values: unknown) =>
    entries(values)
      .filter(([name, value]) => isSensitiveName(name) && isRaw(value))
      .map(([name]) => `${prefix} ${name}`);

  return [
    ...entries(request.auth).filter(([name, value]) => secretAuthFields.has(name) && isRaw(value)).map(([name]) => `Auth ${name}`),
    ...named('Header', request.headers),
    ...named('Query parameter', request.queryParams),
    ...endpointFields(request.endpoint),
  ].map(warning);
}
