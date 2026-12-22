import type { Prisma, Role } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { generateApiToken } from './api-token';
import { Reject, rejectField } from './reject';
import { isRoleAbove } from './roles';

const DAY_MS = 24 * 60 * 60 * 1000;

// Explicit select: tokenHash must never reach a response.
const apiTokenSelect = {
  id: true,
  name: true,
  prefix: true,
  role: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  user: { select: { id: true, firstName: true, lastName: true, email: true } },
} as const;

/** Admins oversee all tokens of the organization; everybody else sees only their own. */
const visibleTokens = (actor: AuthUser): Prisma.ApiTokenWhereInput => ({
  organizationId: actor.organizationId,
  ...(actor.role === 'ADMIN' ? {} : { userId: actor.id }),
});

const tokenEntry = (action: string, token: { id: string; name: string; role: Role }) => ({
  action,
  entityType: 'ApiToken',
  entityId: token.id,
  details: { name: token.name, role: token.role },
});

interface NewApiToken {
  name: string;
  role: Role;
  expiresInDays?: number | null;
}

/** Returns the raw token once; only its hash is stored. */
export async function createApiToken(actor: AuthUser, { name, role, expiresInDays }: NewApiToken) {
  if (isRoleAbove(role, actor.role)) throw rejectField('role', 'The token role cannot be above your own role');

  const { token, prefix, tokenHash } = generateApiToken();
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * DAY_MS) : null;
  const apiToken = await prisma.$transaction(async (tx) => {
    const created = await tx.apiToken.create({
      data: { name, role, prefix, tokenHash, expiresAt, userId: actor.id, organizationId: actor.organizationId },
      select: apiTokenSelect,
    });
    await recordAudit(actor, tokenEntry('api_token.created', created), tx);
    return created;
  });
  return { token, apiToken };
}

export const listApiTokens = (actor: AuthUser) =>
  prisma.apiToken.findMany({
    where: visibleTokens(actor),
    select: apiTokenSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 200,
  });

export async function revokeApiToken(actor: AuthUser, tokenId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const token = await tx.apiToken.findFirst({ where: { id: tokenId, ...visibleTokens(actor) } });
    if (!token) throw new Reject(404, 'API token not found');
    const { count } = await tx.apiToken.updateMany({ where: { id: token.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (count > 0) await recordAudit(actor, tokenEntry('api_token.revoked', token), tx); // repeating it is harmless
  });
}
