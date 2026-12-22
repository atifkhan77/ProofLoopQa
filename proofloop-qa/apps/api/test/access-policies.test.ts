import { describe, expect, it } from 'vitest';
import { hashToken } from '@proofloop/shared';
import { effectiveTokenRole, generateApiToken, isApiToken } from '../src/services/access/api-token';
import { generateInvitation, invitationStatus } from '../src/services/access/invitation';
import { isPasswordSameAsEmail, passwordIssue } from '../src/services/access/password-policy';
import { isRoleAbove, lowerRole } from '../src/services/access/roles';
import { registerSchema } from '../src/validations/auth.validation';
import { acceptInvitationSchema } from '../src/validations/invitation.validation';

const now = new Date('2026-12-22T12:00:00Z');
const past = new Date(now.getTime() - 1);
const future = new Date(now.getTime() + 1);

describe('password policy', () => {
  it.each([
    ['sevenCharacters', 'Abcde1!', 'at least 8'],
    ['seventyThreeBytes', 'a'.repeat(73), 'at most 72'],
    ['multiByteOver72Bytes', 'é'.repeat(37), 'at most 72'],
    ['commonPassword', 'password123', 'too common'],
    ['commonPasswordInOtherCase', 'PassWord123', 'too common'],
  ])('passwordIssue_%s_isRejected', (_name, password, message) => {
    expect(passwordIssue(password)).toContain(message);
  });

  it.each([
    ['documentedExample', 'Passw0rd!'],
    ['exactly72Bytes', 'é'.repeat(36)],
    ['passphrase', 'correct horse battery staple'],
  ])('passwordIssue_%s_isAccepted', (_name, password) => {
    expect(passwordIssue(password)).toBeNull();
  });

  it('isPasswordSameAsEmail_inOtherCase_isTrue', () => {
    expect(isPasswordSameAsEmail('Ada@Example.com', 'ada@example.com')).toBe(true);
    expect(isPasswordSameAsEmail('ada@example.com!', 'ada@example.com')).toBe(false);
  });

  it('registerSchema_passwordEqualsEmail_reportsThePasswordField', () => {
    const result = registerSchema.safeParse({
      email: 'ada@example.com', password: 'ADA@example.com', firstName: 'A', lastName: 'B', organizationName: 'C',
    });

    expect(result.error?.flatten().fieldErrors.password).toHaveLength(1);
  });
});

describe('name limits', () => {
  const names = (first: number, last: number) => ({ firstName: 'f'.repeat(first), lastName: 'l'.repeat(last), password: 'Passw0rd!' });
  const registration = (first: number, last: number, organization: number) =>
    registerSchema.safeParse({ ...names(first, last), email: 'ada@example.com', organizationName: 'o'.repeat(organization) });

  it('registerSchema_namesAtTheLimit_areAccepted', () => {
    expect(registration(50, 50, 100).success).toBe(true);
  });

  it('registerSchema_namesOverTheLimit_reportEachField', () => {
    const errors = registration(51, 51, 101).error?.flatten().fieldErrors;

    expect(Object.keys(errors ?? {}).sort()).toEqual(['firstName', 'lastName', 'organizationName']);
  });

  it('acceptInvitationSchema_names_haveTheSameLimits', () => {
    expect(acceptInvitationSchema.safeParse({ token: 't', ...names(50, 50) }).success).toBe(true);
    const errors = acceptInvitationSchema.safeParse({ token: 't', ...names(51, 51) }).error?.flatten().fieldErrors;
    expect(Object.keys(errors ?? {}).sort()).toEqual(['firstName', 'lastName']);
  });
});

describe('roles', () => {
  it('lowerRole_ofTwoRoles_returnsTheLessPrivileged', () => {
    expect(lowerRole('ADMIN', 'QA_ENGINEER')).toBe('QA_ENGINEER');
    expect(lowerRole('VIEWER', 'QA_LEAD')).toBe('VIEWER');
  });

  it('isRoleAbove_sameRole_isFalse', () => {
    expect(isRoleAbove('QA_LEAD', 'QA_LEAD')).toBe(false);
    expect(isRoleAbove('ADMIN', 'QA_LEAD')).toBe(true);
  });
});

describe('API tokens', () => {
  const active = { role: 'QA_LEAD', expiresAt: null, revokedAt: null, user: { role: 'ADMIN', deletedAt: null } } as const;

  it('generateApiToken_result_isPrefixedAndHashed', () => {
    const { token, prefix, tokenHash } = generateApiToken();

    expect(token).toMatch(/^plf_[\w-]{43}$/);
    expect(isApiToken(token)).toBe(true);
    expect(token.startsWith(prefix)).toBe(true);
    expect(prefix).toHaveLength(10);
    expect(tokenHash).toBe(hashToken(token));
  });

  it.each([
    ['activeToken_keepsItsRole', active, 'QA_LEAD'],
    ['ownerDemoted_dropsToOwnerRole', { ...active, user: { role: 'VIEWER', deletedAt: null } }, 'VIEWER'],
    ['expiresLater_isAccepted', { ...active, expiresAt: future }, 'QA_LEAD'],
    ['expiresNow_isRejected', { ...active, expiresAt: now }, null],
    ['revoked_isRejected', { ...active, revokedAt: past }, null],
    ['ownerDeactivated_isRejected', { ...active, user: { role: 'ADMIN', deletedAt: past } }, null],
  ] as const)('effectiveTokenRole_%s', (_name, token, expected) => {
    expect(effectiveTokenRole(token, now)).toBe(expected);
  });
});

describe('invitations', () => {
  const pending = { acceptedAt: null, revokedAt: null, expiresAt: future, invitedBy: { role: 'ADMIN', deletedAt: null } } as const;

  it('generateInvitation_result_has32RandomBytesAndSevenDays', () => {
    const { token, tokenHash, expiresAt } = generateInvitation(now);

    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(tokenHash).toBe(hashToken(token));
    expect(expiresAt.toISOString()).toBe('2026-12-29T12:00:00.000Z');
  });

  it.each([
    ['open_isPending', pending, 'PENDING'],
    ['pastExpiry_isExpired', { ...pending, expiresAt: past }, 'EXPIRED'],
    ['accepted_staysAcceptedAfterExpiry', { ...pending, acceptedAt: past, expiresAt: past }, 'ACCEPTED'],
    ['revoked_isRevoked', { ...pending, revokedAt: past }, 'REVOKED'],
    ['senderDemoted_isRevoked', { ...pending, invitedBy: { role: 'QA_LEAD', deletedAt: null } }, 'REVOKED'],
    ['senderDeactivated_isRevoked', { ...pending, invitedBy: { role: 'ADMIN', deletedAt: past } }, 'REVOKED'],
    ['senderMissing_isRevoked', { ...pending, invitedBy: null }, 'REVOKED'],
  ] as const)('invitationStatus_%s', (_name, invitation, expected) => {
    expect(invitationStatus(invitation, now)).toBe(expected);
  });
});
