import { randomBytes } from 'node:crypto';
import { hashToken } from '@proofloop/shared';
import type { Prisma, Role } from '@proofloop/prisma';

const VALID_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface InvitationState {
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  invitedBy: { role: Role; deletedAt: Date | null } | null;
}

export function generateInvitation(now: Date): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + VALID_FOR_MS) };
}

/**
 * An invitation stops working when its sender loses admin rights: otherwise a removed admin could
 * let themselves back in through a link they created earlier. Keep in sync with `usableInvitation`.
 */
export function invitationStatus(invitation: InvitationState, now: Date): InvitationStatus {
  if (invitation.acceptedAt) return 'ACCEPTED';
  const senderIsAdmin = invitation.invitedBy?.role === 'ADMIN' && invitation.invitedBy.deletedAt === null;
  if (invitation.revokedAt || !senderIsAdmin) return 'REVOKED';
  return invitation.expiresAt <= now ? 'EXPIRED' : 'PENDING';
}

/** The PENDING condition of `invitationStatus` as a query. */
export const usableInvitation = (token: string, now: Date): Prisma.InvitationWhereInput => ({
  tokenHash: hashToken(token),
  acceptedAt: null,
  revokedAt: null,
  expiresAt: { gt: now },
  invitedBy: { role: 'ADMIN', deletedAt: null },
});
