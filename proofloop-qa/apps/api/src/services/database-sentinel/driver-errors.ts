import { TargetError } from './errors';

const MAX_MESSAGE = 300;
const HIDDEN = '[hidden]';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part; // a stray % is not an escape sequence
  }
}

/** Removes user, password, host and database name of the connection from a server message. */
export function hideConnectionDetails(message: string, connectionString: string): string {
  const url = new URL(connectionString);
  const parts = [url.password, url.username, url.hostname, url.pathname.slice(1)];
  const secrets = [...new Set(parts.flatMap((part) => [part, decoded(part)]))].filter(Boolean).sort((a, b) => b.length - a.length);
  return secrets.reduce(
    // Whole words only, so that a user called "a" does not blank every letter a.
    (text, secret) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(secret)}(?![\\p{L}\\p{N}_])`, 'gu'), HIDDEN),
    message,
  );
}

interface DriverError {
  code?: unknown;
  message?: unknown;
  meta?: { code?: unknown; message?: unknown };
}

/** SQLSTATE classes 08 (connection), 28 (authorization), 3D (database), 53/57P (server not available). */
const CONNECTION_SQLSTATE = /^(08|28|3D|53|57P)/;

/**
 * Turns a driver error into a message for users. Only what the database server said about the
 * query itself is passed on; connection errors quote host, user or database, so they are replaced.
 */
export function toTargetError(error: unknown, connectionString: string): TargetError {
  if (error instanceof TargetError) return error;
  const { code, message, meta } = (error ?? {}) as DriverError;
  const sqlState = typeof meta?.code === 'string' ? meta.code : '';

  if (code === 'P2010' && typeof meta?.message === 'string' && /^[0-9A-Z]{5}$/.test(sqlState) && !CONNECTION_SQLSTATE.test(sqlState)) {
    if (sqlState === '57014') return new TargetError('Query failed: it took longer than the time limit');
    const text = meta.message.replace(/^ERROR:\s*/, '');
    return new TargetError(`Query failed: ${hideConnectionDetails(text, connectionString).slice(0, MAX_MESSAGE)}`);
  }
  if (sqlState.startsWith('28') || /authentication failed/i.test(String(message))) {
    return new TargetError('The target database rejected the user name or password', true);
  }
  if (sqlState.startsWith('3D') || /database .* does not exist/i.test(String(message))) {
    return new TargetError('The database named in the connection does not exist on the server', true);
  }
  if (code === 'P2010') return new TargetError('Query failed: the target database gave no usable reason');
  return new TargetError('Could not connect to the target database, or the connection was lost', true);
}
