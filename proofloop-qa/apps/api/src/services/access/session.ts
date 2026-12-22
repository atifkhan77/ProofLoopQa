import jwt, { type SignOptions } from 'jsonwebtoken';
import type { Role } from '@proofloop/prisma';
import { config } from '../../config';

interface SessionUser {
  id: string;
  role: Role;
  organizationId: string;
}

export interface SessionClaims {
  userId: string;
  issuedAtMs: number | undefined;
  /** False for tokens that only carry the standard `iat`, which is in whole seconds. */
  isPrecise: boolean;
}

/** `iatMs` repeats `iat` in milliseconds, so that revocation is exact within the same second. */
export function signSession(user: SessionUser): string {
  return jwt.sign(
    { id: user.id, role: user.role, organizationId: user.organizationId, iatMs: Date.now() },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.sessionExpiration as SignOptions['expiresIn'] },
  );
}

/** Throws when the token is invalid or expired. */
export function verifySession(token: string): SessionClaims {
  const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  if (typeof decoded.id !== 'string') throw new Error('Token payload missing id');
  if (typeof decoded.iatMs === 'number') return { userId: decoded.id, issuedAtMs: decoded.iatMs, isPrecise: true };
  const issuedAtMs = decoded.iat === undefined ? undefined : decoded.iat * 1000;
  return { userId: decoded.id, issuedAtMs, isPrecise: false };
}

/** SEC-14: sessions issued before the last password change or "sign out everywhere" are revoked. */
export function isSessionRevoked(claims: SessionClaims, passwordChangedAt: Date | null): boolean {
  if (!passwordChangedAt) return false;
  if (claims.issuedAtMs === undefined) return true;
  const changedAt = passwordChangedAt.getTime();
  return claims.issuedAtMs < (claims.isPrecise ? changedAt : Math.floor(changedAt / 1000) * 1000);
}
