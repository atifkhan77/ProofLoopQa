import { Request, Response, NextFunction } from 'express';
import { Role } from '@proofloop/prisma';
import { hashToken } from '@proofloop/shared';
import { prisma } from '../db';
import { effectiveTokenRole, isApiToken, lastUsedCutoff } from '../services/access/api-token';
import { isSessionRevoked, verifySession, type SessionClaims } from '../services/access/session';

export interface AuthUser {
  id: string;
  role: Role;
  organizationId: string;
  /** Set when the request was made with an API token instead of a session. */
  apiTokenId?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

/** Rejection of a credential; `message` goes to the client after "Unauthorized: ". */
class InvalidCredential extends Error {}

/** Live lookup on each request: catches deactivated users, role changes and org moves at once. */
async function userFromSession(token: string): Promise<AuthUser> {
  let claims: SessionClaims;
  try {
    claims = verifySession(token);
  } catch {
    throw new InvalidCredential('Invalid or expired token');
  }

  const user = await prisma.user.findUnique({
    where: { id: claims.userId },
    select: { role: true, organizationId: true, deletedAt: true, passwordChangedAt: true },
  });
  if (!user) throw new InvalidCredential('User no longer exists');
  if (user.deletedAt !== null) throw new InvalidCredential('Account deactivated');
  if (isSessionRevoked(claims, user.passwordChangedAt)) {
    throw new InvalidCredential('Session expired after a password change');
  }

  // Fresh data overrides the (possibly stale) JWT payload.
  return { id: claims.userId, role: user.role, organizationId: user.organizationId };
}

/** Machine access: acts as its owner, capped at the token's own role. */
async function userFromApiToken(token: string): Promise<AuthUser> {
  const now = new Date();
  const found = await prisma.apiToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, role: true, organizationId: true, deletedAt: true } } },
  });
  const role = found && effectiveTokenRole(found, now);
  if (!found || !role) throw new InvalidCredential('Invalid, expired or revoked API token');

  const cutoff = lastUsedCutoff(now);
  if (!found.lastUsedAt || found.lastUsedAt < cutoff) {
    // The condition is repeated in the query so that parallel CI jobs cause one write, not many.
    await prisma.apiToken.updateMany({
      where: { id: found.id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: cutoff } }] },
      data: { lastUsedAt: now },
    });
  }
  return { id: found.user.id, role, organizationId: found.user.organizationId, apiTokenId: found.id };
}

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  // Already authenticated in this request (AUTH-16: project.routes' router-level guard plus the
  // per-route guard of routers sharing the /api/projects prefix): skip the second DB lookup.
  if (req.user) {
    next();
    return;
  }

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: No token provided' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();

  try {
    req.user = await (isApiToken(token) ? userFromApiToken(token) : userFromSession(token));
  } catch (error) {
    if (error instanceof InvalidCredential) {
      res.status(401).json({ error: `Unauthorized: ${error.message}` });
      return;
    }
    // A DB failure is a server problem, NOT an auth failure: returning 401 here
    // would make the web client drop the token and log every user out.
    console.error(error);
    res.status(503).json({ error: 'Service temporarily unavailable' });
    return;
  }

  next();
};

/**
 * Account and access management needs a signed-in person: a leaked CI token must not be able to
 * create further credentials or lock people out. Use after `authenticate`.
 */
export const requireSession = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.user.apiTokenId) {
    res.status(403).json({ error: 'Forbidden: API tokens cannot be used here. Sign in instead.' });
    return;
  }
  next();
};

// Synchronous: relies on the fresh req.user.role set by authenticate.
export const requireRole = (allowedRoles: Role[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: Insufficient permissions' });
      return;
    }

    next();
  };
};
