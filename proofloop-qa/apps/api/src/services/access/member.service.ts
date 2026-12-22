import { Prisma, type Role } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { Reject } from './reject';

const userSelect = { id: true, email: true, firstName: true, lastName: true, role: true, createdAt: true } as const;

/** Postgres serialization failure (Prisma P2034): a concurrent transaction won. */
const isSerializationFailure = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';

/**
 * Runs `fn` in a SERIALIZABLE transaction. The last-admin rule is "count admins, then change
 * one": two admins demoting/deactivating each other at the same time would both see 2 admins
 * and leave the organization with none. Serializable isolation makes one of them fail (P2034),
 * which is answered with 409 so the client can retry.
 */
async function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (isSerializationFailure(error)) throw new Reject(409, 'The organization was changed concurrently, please retry');
    throw error;
  }
}

async function assertNotLastAdmin(tx: Prisma.TransactionClient, organizationId: string, message: string) {
  const admins = await tx.user.count({ where: { organizationId, role: 'ADMIN', deletedAt: null } });
  if (admins <= 1) throw new Reject(400, message);
}

const userEntry = (action: string, target: { id: string; email: string }, details = {}) => ({
  action,
  entityType: 'User',
  entityId: target.id,
  details: { email: target.email, ...details },
});

export const listMembers = (organizationId: string, includeDeactivated: boolean) =>
  prisma.user.findMany({
    where: { organizationId, ...(includeDeactivated ? {} : { deletedAt: null }) },
    select: includeDeactivated ? { ...userSelect, deletedAt: true } : userSelect,
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
  });

export const changeRole = (actor: AuthUser, userId: string, role: Role) =>
  serializable(async (tx) => {
    const { organizationId } = actor;
    const target = await tx.user.findFirst({ where: { id: userId, organizationId, deletedAt: null } });
    if (!target) throw new Reject(404, 'User not found or deactivated');

    // Safeguard: the organization must keep at least one active administrator.
    if (target.role === 'ADMIN' && role !== 'ADMIN') {
      await assertNotLastAdmin(tx, organizationId, 'Cannot demote the last administrator of the organization');
    }

    const updated = await tx.user.update({ where: { id: target.id }, data: { role }, select: userSelect });
    if (target.role !== role) {
      await recordAudit(actor, userEntry('user.role_changed', target, { role: { from: target.role, to: role } }), tx);
    }
    return updated;
  });

export const deactivateMember = (actor: AuthUser, userId: string) =>
  serializable(async (tx) => {
    const { organizationId } = actor;
    const target = await tx.user.findFirst({ where: { id: userId, organizationId, deletedAt: null } });
    if (!target) throw new Reject(404, 'User not found or already deactivated');

    if (target.role === 'ADMIN') {
      await assertNotLastAdmin(tx, organizationId, 'Cannot deactivate the last administrator of the organization');
    }

    const now = new Date();
    await tx.user.update({ where: { id: target.id }, data: { deletedAt: now, resetToken: null, resetTokenExpiry: null } });
    // Revoked, not just unusable: a later reactivation must not bring old credentials back to life.
    const tokens = await tx.apiToken.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.invitation.updateMany({
      where: { invitedById: target.id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    await recordAudit(actor, userEntry('user.deactivated', target, { revokedCredentials: tokens.count }), tx);
  });

export const reactivateMember = (actor: AuthUser, userId: string) =>
  serializable(async (tx) => {
    const target = await tx.user.findFirst({
      where: { id: userId, organizationId: actor.organizationId, deletedAt: { not: null } },
    });
    if (!target) throw new Reject(404, 'User not found or not deactivated');

    // passwordChangedAt: sessions from before the deactivation stay ended.
    const data = { deletedAt: null, passwordChangedAt: new Date() };
    const updated = await tx.user.update({ where: { id: target.id }, data, select: userSelect });
    await recordAudit(actor, userEntry('user.reactivated', target, { role: target.role }), tx);
    return updated;
  });
