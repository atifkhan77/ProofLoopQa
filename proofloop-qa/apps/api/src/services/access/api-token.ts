import { randomBytes } from 'node:crypto';
import { hashToken } from '@proofloop/shared';
import type { Role } from '@proofloop/prisma';
import { lowerRole } from './roles';

export const API_TOKEN_PREFIX = 'plf_';
/** Shown in lists: enough to recognize a token, useless for guessing it (6 of 43 random characters). */
const VISIBLE_CHARS = API_TOKEN_PREFIX.length + 6;
const LAST_USED_RESOLUTION_MS = 60_000;

export interface ApiTokenState {
  role: Role;
  expiresAt: Date | null;
  revokedAt: Date | null;
  user: { role: Role; deletedAt: Date | null };
}

export function generateApiToken(): { token: string; prefix: string; tokenHash: string } {
  const token = API_TOKEN_PREFIX + randomBytes(32).toString('base64url');
  return { token, prefix: token.slice(0, VISIBLE_CHARS), tokenHash: hashToken(token) };
}

export const isApiToken = (credential: string): boolean => credential.startsWith(API_TOKEN_PREFIX);

/** Role the token may act with now, or null when it must be rejected. */
export function effectiveTokenRole(token: ApiTokenState, now: Date): Role | null {
  if (token.revokedAt || token.user.deletedAt) return null;
  if (token.expiresAt && token.expiresAt <= now) return null;
  return lowerRole(token.role, token.user.role);
}

/** Newest lastUsedAt that is old enough to be refreshed: at most one write per minute and token. */
export const lastUsedCutoff = (now: Date): Date => new Date(now.getTime() - LAST_USED_RESOLUTION_MS);
