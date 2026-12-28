import { decryptSecret, encryptSecret, VAULT_CONTEXT } from '@proofloop/shared';
import { assertSafeHost, isSsrfError } from '../../utils/ssrf-guard';
import { TargetError } from './errors';

const CONNECT_TIMEOUT_SECONDS = 5;
// Backstop for a server that accepts the connection but never answers; above the statement timeout.
const SOCKET_TIMEOUT_SECONDS = 10;

/** The driver prefers these over the host in the URL, which is the one the SSRF check sees. */
const HOST_OVERRIDES = ['host', 'hostaddr', 'port'];
const KEPT_PARAMETERS = ['schema', 'sslmode', 'pgbouncer'];

export const encryptConnection = (connectionString: string) => encryptSecret(connectionString, VAULT_CONTEXT.databaseConnection);

/** Rows saved before encryption existed hold plaintext, which decryptSecret returns unchanged. */
export function decryptConnection(stored: string): string {
  try {
    return decryptSecret(stored, VAULT_CONTEXT.databaseConnection);
  } catch {
    throw new TargetError('The saved connection can no longer be decrypted. Configure it again.', true);
  }
}

const INVALID_URL = 'Connection string must be a postgres:// or postgresql:// URL';

function parseConnection(connectionString: string): URL | null {
  if (!/^postgres(ql)?:\/\/[^/]+/i.test(connectionString) || !URL.canParse(connectionString)) return null;
  const url = new URL(connectionString);
  return url.hostname ? url : null;
}

/** Reason why a connection string cannot be saved, or null. */
export function connectionStringError(connectionString: string): string | null {
  const url = parseConnection(connectionString);
  if (!url) return INVALID_URL;
  const override = HOST_OVERRIDES.find((name) => url.searchParams.has(name));
  return override ? `The "${override}" parameter is not allowed: put the host and port in the URL itself` : null;
}

/**
 * URL for the driver with an allowlist of parameters. Others are dropped, also for connections
 * saved before validation: `host` would bypass the SSRF check, `sslcert` reads local files.
 */
export function driverUrl(connectionString: string): string {
  const url = new URL(connectionString);
  const kept = KEPT_PARAMETERS.flatMap((name) => {
    const value = url.searchParams.get(name);
    return value === null ? [] : [[name, value]];
  });
  url.search = new URLSearchParams([
    ...kept,
    ['connection_limit', '1'],
    ['connect_timeout', String(CONNECT_TIMEOUT_SECONDS)],
    ['socket_timeout', String(SOCKET_TIMEOUT_SECONDS)],
  ]).toString();
  return url.toString();
}

/** Target host must be public: blocks the app's own database, localhost and internal networks. */
export async function assertSafeConnection(connectionString: string): Promise<void> {
  const url = parseConnection(connectionString);
  if (!url) throw new TargetError(INVALID_URL, true);
  try {
    await assertSafeHost(url.hostname, url.port || '5432');
  } catch (error) {
    if (isSsrfError(error)) throw new TargetError('Database host must be a public address', true);
    throw new TargetError('Database host could not be resolved', true);
  }
}
