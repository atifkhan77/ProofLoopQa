import type { Role } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { isUniqueViolation } from '../../utils/http-error';
import { hashPassword } from '../../utils/password';
import { PASSWORD_IS_EMAIL } from '../../validations/auth.validation';
import { recordAudit } from '../audit.service';
import { BCRYPT_ROUNDS, publicUserSelect } from './account.service';
import { generateInvitation, invitationStatus, usableInvitation, type InvitationState } from './invitation';
import { isPasswordSameAsEmail } from './password-policy';
import { Reject, rejectField } from './reject';

// Explicit select: tokenHash must never reach a response.
const invitationSelect = {
  id: true,
  email: true,
  role: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  createdAt: true,
  invitedBy: { select: { id: true, firstName: true, lastName: true, role: true, deletedAt: true } },
} as const;

type InvitationRow = InvitationState & { invitedBy: { id: string; firstName: string; lastName: string } | null };

function toResponse<T extends InvitationRow>(invitation: T, now = new Date()) {
  const { invitedBy: sender } = invitation;
  return {
    ...invitation,
    invitedBy: sender && { id: sender.id, firstName: sender.firstName, lastName: sender.lastName },
    status: invitationStatus(invitation, now),
  };
}

const invitationEntry = (action: string, invitation: { id: string; email: string; role: Role }) => ({
  action,
  entityType: 'Invitation',
  entityId: invitation.id,
  details: { email: invitation.email, role: invitation.role },
});

async function assertEmailIsFree(email: string, organizationId: string) {
  const existing = await prisma.user.findUnique({ where: { email }, select: { organizationId: true, deletedAt: true } });
  if (!existing) return;
  const isOwnDeactivated = existing.organizationId === organizationId && existing.deletedAt !== null;
  throw new Reject(
    409,
    isOwnDeactivated ? 'This email belongs to a deactivated member. Reactivate the member instead.' : 'Email already in use',
  );
}

/** Returns the raw token once. A new invitation replaces earlier open ones for the same address. */
export async function createInvitation(actor: AuthUser, email: string, role: Role) {
  const { organizationId } = actor;
  await assertEmailIsFree(email, organizationId);

  const now = new Date();
  const { token, tokenHash, expiresAt } = generateInvitation(now);
  const invitation = await prisma.$transaction(async (tx) => {
    await tx.invitation.updateMany({
      where: { organizationId, email, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    const created = await tx.invitation.create({
      data: { email, role, tokenHash, expiresAt, organizationId, invitedById: actor.id },
      select: invitationSelect,
    });
    await recordAudit(actor, invitationEntry('invitation.created', created), tx);
    return created;
  });
  return { token, invitation: toResponse(invitation, now) };
}

export async function listInvitations(organizationId: string) {
  const invitations = await prisma.invitation.findMany({
    where: { organizationId },
    select: invitationSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 200,
  });
  return invitations.map((invitation) => toResponse(invitation));
}

export async function revokeInvitation(actor: AuthUser, invitationId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const invitation = await tx.invitation.findFirst({ where: { id: invitationId, organizationId: actor.organizationId } });
    if (!invitation) throw new Reject(404, 'Invitation not found');
    // Conditional: the invitee may accept at this very moment.
    const { count } = await tx.invitation.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw new Reject(409, 'The invitation was already accepted or revoked');
    await recordAudit(actor, invitationEntry('invitation.revoked', invitation), tx);
  });
}

/** One answer for unknown, used, revoked and expired links: do not reveal which it was. */
const invalidInvitation = () => new Reject(404, 'This invitation is invalid or has expired');

export async function inspectInvitation(token: string) {
  const invitation = await prisma.invitation.findFirst({
    where: usableInvitation(token, new Date()),
    select: { email: true, role: true, expiresAt: true, organization: { select: { name: true } } },
  });
  if (!invitation) throw invalidInvitation();
  const { organization, ...rest } = invitation;
  return { ...rest, organizationName: organization.name };
}

interface Acceptance {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
}

export async function acceptInvitation({ token, password, firstName, lastName }: Acceptance) {
  const { email } = await inspectInvitation(token); // before the expensive hash
  if (isPasswordSameAsEmail(password, email)) throw rejectField('password', PASSWORD_IS_EMAIL);
  const passwordHash = await hashPassword(password, BCRYPT_ROUNDS);

  try {
    return await prisma.$transaction(async (tx) => {
      const now = new Date();
      const invitation = await tx.invitation.findFirst({ where: usableInvitation(token, now) });
      if (!invitation) throw invalidInvitation();
      // Own columns only: Prisma then puts the conditions into the UPDATE itself, so parallel
      // requests wait for the row lock and match 0 rows afterwards.
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: now },
      });
      if (claimed.count === 0) throw invalidInvitation();
      const user = await tx.user.create({
        data: { email, passwordHash, firstName, lastName, role: invitation.role, organizationId: invitation.organizationId },
        select: publicUserSelect,
      });
      await recordAudit(user, invitationEntry('invitation.accepted', invitation), tx);
      return user;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new Reject(409, 'Email already in use'); // registered since the invitation
    throw error;
  }
}
