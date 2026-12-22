import path from 'node:path';
import dotenv from 'dotenv';
import { vaultKey } from '@proofloop/shared';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const PLACEHOLDER_SECRET = 'generate-a-secure-random-string-here';

function requireJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === PLACEHOLDER_SECRET || secret.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters');
  }
  return secret;
}

/** Number of reverse proxies in front of the API. Behind one, all clients would otherwise share its IP. */
export function parseTrustProxy(value: string | undefined): number {
  const hops = Number(value || 0);
  if (!Number.isInteger(hops) || hops < 0) throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the API');
  return hops;
}

/** Processes of the cluster entry, limited to the available CPUs. */
export function workerCount(value: string | undefined, cpus: number): number {
  const requested = Number(value);
  return Number.isInteger(requested) && requested > 0 ? Math.min(requested, cpus) : 1;
}

export const config = {
  port: Number(process.env.PORT) || 4000,
  jwtSecret: requireJwtSecret(),
  sessionExpiration: process.env.SESSION_EXPIRATION || '7d',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  // Browser origins allowed by CORS (comma-separated). Default: FRONTEND_URL or the Vite dev server.
  corsOrigins: (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean),
};

vaultKey(); // fail at startup, not on the first secret, when ENCRYPTION_KEY is missing or malformed
