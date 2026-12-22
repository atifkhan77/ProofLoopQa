import { createHash } from 'node:crypto';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';
import { API_ORIGIN } from './helpers/env';

/**
 * Settings & Access API: invitations, reactivation, API tokens, password change, sign out
 * everywhere, password policy and the audit log viewer.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E Access ${runId}`;
const PASSWORD = 'Passw0rd!';
const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000';

interface Member {
  id: string;
  email: string;
  token: string;
  ctx: APIRequestContext;
}

const contexts: APIRequestContext[] = [];
let anon: APIRequestContext;
let orgId: string;
let admin: Member;
let admin2: Member;
let engineer: Member;
let viewer: Member;
let other: Member;

const emailOf = (tag: string) => `e2e-access-${tag}-${runId}@example.com`;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

async function client(token?: string) {
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {} });
  contexts.push(ctx);
  return ctx;
}

async function register(tag: string) {
  const data = { email: emailOf(tag), password: PASSWORD, firstName: tag, lastName: 'Access', organizationName: `${ORG_PREFIX} ${tag}` };
  const res = await anon.post('auth/register', { data });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  return { id: user.id, email: user.email, token, organizationId: user.organizationId, ctx: await client(token) };
}

async function member(tag: string, role: Role): Promise<Member> {
  const user = await register(tag);
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return user;
}

async function invite(tag: string, role: Role = 'QA_ENGINEER', sender = admin) {
  const res = await sender.ctx.post('organization/invitations', { data: { email: emailOf(tag), role } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return { id: body.id as string, token: new URL(body.inviteUrl).searchParams.get('token')!, body };
}

const accept = (token: string, password = PASSWORD) =>
  anon.post('invitations/accept', { data: { token, firstName: 'New', lastName: 'Member', password } });

async function apiToken(owner: Member, role: Role, expiresInDays?: number) {
  const res = await owner.ctx.post('organization/api-tokens', { data: { name: `ci-${role}`, role, expiresInDays } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return { id: body.id as string, body, ctx: await client(body.token) };
}

const auditActions = async (entityId: string) =>
  (await prisma.auditLog.findMany({ where: { entityId, organizationId: orgId }, orderBy: { createdAt: 'asc' } })).map((e) => e.action);

test.beforeAll(async () => {
  anon = await client();
  const first = await register('admin');
  orgId = first.organizationId;
  admin = first;
  admin2 = await member('admin2', 'ADMIN');
  engineer = await member('engineer', 'QA_ENGINEER');
  viewer = await member('viewer', 'VIEWER');
  other = await register('other');
});

test.afterAll(async () => {
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test.describe('Invitations', () => {
  test('invite_byAdmin_createsMemberAndSession', async () => {
    const { id, token, body } = await invite('invitee', 'QA_LEAD');

    // Only the hash is stored; it is never returned. Valid for 7 days.
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(body).toMatchObject({ email: emailOf('invitee'), role: 'QA_LEAD', status: 'PENDING', invitedBy: { id: admin.id } });
    expect(body).not.toHaveProperty('tokenHash');
    expect((await prisma.invitation.findUniqueOrThrow({ where: { id } })).tokenHash).toBe(sha256(token));
    expect(Date.parse(body.expiresAt) - Date.parse(body.createdAt)).toBeGreaterThan(6.9 * 86_400_000);

    const inspected = await anon.post('invitations/inspect', { data: { token } });
    expect(inspected.status()).toBe(200);
    expect(await inspected.json()).toMatchObject({ email: emailOf('invitee'), role: 'QA_LEAD', organizationName: `${ORG_PREFIX} admin` });

    const accepted = await accept(token);
    expect(accepted.status()).toBe(201);
    const session = await accepted.json();
    expect(session.user).toMatchObject({ email: emailOf('invitee'), role: 'QA_LEAD', organizationId: orgId });
    expect((await (await client(session.token)).get('auth/me')).status()).toBe(200);
    expect((await anon.post('auth/login', { data: { email: emailOf('invitee'), password: PASSWORD } })).status()).toBe(200);

    const list = await (await admin.ctx.get('organization/invitations')).json();
    expect(list.find((i: { id: string }) => i.id === id).status).toBe('ACCEPTED');
    expect(JSON.stringify(list)).not.toContain(sha256(token));
    expect(await auditActions(id)).toEqual(['invitation.created', 'invitation.accepted']);
  });

  test('accept_inParallel_createsExactlyOneUser', async () => {
    const { token } = await invite('parallel');

    const statuses = (await Promise.all(Array.from({ length: 6 }, () => accept(token)))).map((res) => res.status()).sort();

    // 404, not 409: the losers fail on the claimed invitation, before the unique email.
    expect(statuses).toEqual([201, 404, 404, 404, 404, 404]);
    expect((await accept(token)).status()).toBe(404);
  });

  test('accept_unknownExpiredRevokedOrDemotedSender_isRejectedAlike', async () => {
    const expired = await invite('expired');
    await prisma.invitation.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const revoked = await invite('revoked');
    expect((await admin.ctx.delete(`organization/invitations/${revoked.id}`)).status()).toBe(204);
    const orphaned = await invite('orphaned', 'ADMIN', admin2);
    await prisma.user.update({ where: { id: admin2.id }, data: { role: 'QA_LEAD' } });

    for (const token of ['unknown-token', expired.token, revoked.token, orphaned.token]) {
      const inspected = await anon.post('invitations/inspect', { data: { token } });
      expect(inspected.status()).toBe(404);
      expect(await inspected.json()).toEqual({ error: 'This invitation is invalid or has expired' });
      expect((await accept(token)).status()).toBe(404);
    }
    await prisma.user.update({ where: { id: admin2.id }, data: { role: 'ADMIN' } });
    expect(await auditActions(revoked.id)).toEqual(['invitation.created', 'invitation.revoked']);
    expect((await admin.ctx.delete(`organization/invitations/${revoked.id}`)).status()).toBe(409);
  });

  test('invite_sameAddressAgain_replacesTheEarlierLink', async () => {
    const first = await invite('twice');
    const second = await invite('twice', 'VIEWER');

    expect((await anon.post('invitations/inspect', { data: { token: first.token } })).status()).toBe(404);
    expect((await anon.post('invitations/inspect', { data: { token: second.token } })).status()).toBe(200);
  });

  test('invite_registeredEmail_answers409', async () => {
    for (const email of [viewer.email, other.email.toUpperCase()]) {
      const res = await admin.ctx.post('organization/invitations', { data: { email, role: 'VIEWER' } });
      expect(res.status()).toBe(409);
      expect(await res.json()).toEqual({ error: 'Email already in use' });
    }
  });

  test('accept_emailRegisteredMeanwhile_answers409AndKeepsTheInvitationUnused', async () => {
    const { id, token } = await invite('meanwhile');
    await register('meanwhile');

    expect((await accept(token)).status()).toBe(409);
    expect((await prisma.invitation.findUniqueOrThrow({ where: { id } })).acceptedAt).toBeNull();
  });

  test('invitations_invalidInput_answers400', async () => {
    const bad = await admin.ctx.post('organization/invitations', { data: { email: 'nope', role: 'ROOT' } });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).details).sort()).toEqual(['email', 'role']);

    const { token } = await invite('weak');
    for (const password of ['short', 'password123', emailOf('weak').toUpperCase()]) {
      const res = await accept(token, password);
      expect(res.status(), password).toBe(400);
      expect((await res.json()).details.password, password).toHaveLength(1);
    }
  });

  test('invitations_otherRolesAndTenants_areRefused', async () => {
    const { id } = await invite('guarded');

    for (const user of [engineer, viewer]) {
      expect((await user.ctx.get('organization/invitations')).status()).toBe(403);
      expect((await user.ctx.post('organization/invitations', { data: { email: emailOf('x'), role: 'VIEWER' } })).status()).toBe(403);
      expect((await user.ctx.delete(`organization/invitations/${id}`)).status()).toBe(403);
    }
    expect((await anon.get('organization/invitations')).status()).toBe(401);
    expect((await other.ctx.delete(`organization/invitations/${id}`)).status()).toBe(404);
    expect(await (await other.ctx.get('organization/invitations')).json()).toEqual([]);
  });
});

test.describe('Reactivation', () => {
  test('reactivate_deactivatedMember_canSignInAgainButOldCredentialsStayDead', async () => {
    const user = await member('returning', 'QA_ENGINEER');
    const ci = await apiToken(user, 'QA_ENGINEER');
    const path = `organization/users/${user.id}`;
    expect((await admin.ctx.delete(path)).status()).toBe(204);
    expect((await ci.ctx.get('projects')).status()).toBe(401);

    const invited = await admin.ctx.post('organization/invitations', { data: { email: user.email, role: 'VIEWER' } });
    expect(invited.status()).toBe(409);
    expect((await invited.json()).error).toContain('Reactivate the member instead');

    const active = await (await admin.ctx.get('organization/users')).json();
    expect(active.map((u: { id: string }) => u.id)).not.toContain(user.id);
    const all = await (await admin.ctx.get('organization/users?includeDeactivated=true')).json();
    expect(all.find((u: { id: string }) => u.id === user.id).deletedAt).not.toBeNull();

    const res = await admin.ctx.post(`${path}/reactivate`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ id: user.id, role: 'QA_ENGINEER' });
    expect((await user.ctx.get('auth/me')).status()).toBe(401);
    expect((await ci.ctx.get('projects')).status()).toBe(401);
    expect((await anon.post('auth/login', { data: { email: user.email, password: PASSWORD } })).status()).toBe(200);
    expect(await auditActions(user.id)).toEqual(['user.deactivated', 'user.reactivated']);
  });

  test('reactivate_notDeactivatedForeignOrForbidden_isRefused', async () => {
    expect((await admin.ctx.post(`organization/users/${viewer.id}/reactivate`)).status()).toBe(404);
    expect((await admin.ctx.post(`organization/users/${UNKNOWN_ID}/reactivate`)).status()).toBe(404);
    expect((await viewer.ctx.post(`organization/users/${viewer.id}/reactivate`)).status()).toBe(403);
    expect((await admin.ctx.get('organization/users?includeDeactivated=maybe')).status()).toBe(400);

    await prisma.user.update({ where: { id: viewer.id }, data: { deletedAt: new Date() } });
    expect((await other.ctx.post(`organization/users/${viewer.id}/reactivate`)).status()).toBe(404);
    await prisma.user.update({ where: { id: viewer.id }, data: { deletedAt: null } });
  });
});

test.describe('API tokens', () => {
  test('apiToken_create_showsTheTokenOnceAndStoresOnlyTheHash', async () => {
    const { id, body } = await apiToken(engineer, 'QA_ENGINEER', 30);

    expect(body.token).toMatch(/^plf_[\w-]{43}$/);
    expect(body.token.startsWith(body.prefix)).toBe(true);
    expect(body).not.toHaveProperty('tokenHash');
    expect((await prisma.apiToken.findUniqueOrThrow({ where: { id } })).tokenHash).toBe(sha256(body.token));
    const list = await (await engineer.ctx.get('organization/api-tokens')).text();
    expect(list).toContain(id);
    expect(list).not.toContain(body.token);
    expect(list).not.toContain(sha256(body.token));
  });

  test('apiToken_role_isTheLowerOfTokenAndOwner', async () => {
    const owner = await member('tokenowner', 'ADMIN');
    const readOnly = await apiToken(owner, 'VIEWER');
    const lead = await apiToken(owner, 'QA_LEAD');

    expect((await readOnly.ctx.get('projects')).status()).toBe(200);
    expect((await readOnly.ctx.post('projects', { data: { name: 'x' } })).status()).toBe(403);
    expect((await lead.ctx.post('projects', { data: { name: `${ORG_PREFIX} ci` } })).status()).toBe(201);

    await prisma.user.update({ where: { id: owner.id }, data: { role: 'VIEWER' } });
    expect((await lead.ctx.post('projects', { data: { name: 'x' } })).status()).toBe(403);
    expect((await (await lead.ctx.get('projects')).json()).length).toBeGreaterThan(0);
  });

  test('apiToken_revokedExpiredUnknownOrOwnerDeactivated_answers401', async () => {
    const owner = await member('leaver', 'QA_LEAD');
    const revoked = await apiToken(engineer, 'VIEWER');
    const expired = await apiToken(engineer, 'VIEWER', 1);
    const orphan = await apiToken(owner, 'VIEWER');
    for (const { ctx } of [revoked, expired, orphan]) expect((await ctx.get('projects')).status()).toBe(200);

    expect((await engineer.ctx.delete(`organization/api-tokens/${revoked.id}`)).status()).toBe(204);
    await prisma.apiToken.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await prisma.user.update({ where: { id: owner.id }, data: { deletedAt: new Date() } });

    for (const ctx of [revoked.ctx, expired.ctx, orphan.ctx, await client('plf_unknown')]) {
      expect((await ctx.get('projects')).status()).toBe(401);
    }
    expect(await auditActions(revoked.id)).toEqual(['api_token.created', 'api_token.revoked']);
  });

  test('apiToken_lastUsedAt_isWrittenAtMostOncePerMinute', async () => {
    const { id, ctx } = await apiToken(engineer, 'VIEWER');
    const lastUsed = async () => (await prisma.apiToken.findUniqueOrThrow({ where: { id } })).lastUsedAt;
    expect(await lastUsed()).toBeNull();

    await ctx.get('projects');
    const first = await lastUsed();
    await ctx.get('projects');
    expect(await lastUsed()).toEqual(first);

    const twoMinutesAgo = new Date(Date.now() - 120_000);
    await prisma.apiToken.update({ where: { id }, data: { lastUsedAt: twoMinutesAgo } });
    await ctx.get('projects');
    expect((await lastUsed())!.getTime()).toBeGreaterThan(twoMinutesAgo.getTime());
  });

  test('apiToken_onAccessManagement_isForbidden', async () => {
    const { ctx } = await apiToken(admin, 'ADMIN');

    const attempts = [
      ctx.get('organization/api-tokens'),
      ctx.post('organization/api-tokens', { data: { name: 'more', role: 'ADMIN' } }),
      ctx.get('organization/users'),
      ctx.patch(`organization/users/${viewer.id}/role`, { data: { role: 'ADMIN' } }),
      ctx.delete(`organization/users/${viewer.id}`),
      ctx.post(`organization/users/${viewer.id}/reactivate`),
      ctx.post('organization/invitations', { data: { email: emailOf('sneaky'), role: 'ADMIN' } }),
      ctx.post('auth/change-password', { data: { currentPassword: PASSWORD, newPassword: 'Another-Passw0rd' } }),
      ctx.post('auth/logout-all'),
    ];

    for (const res of await Promise.all(attempts)) expect(res.status(), res.url()).toBe(403);
  });

  test('apiToken_invalidInputOrRoleAboveOwn_isRefused', async () => {
    const above = await engineer.ctx.post('organization/api-tokens', { data: { name: 'x', role: 'QA_LEAD' } });
    expect(above.status()).toBe(400);
    expect((await above.json()).details).toEqual({ role: ['The token role cannot be above your own role'] });
    for (const data of [{ name: ' ', role: 'VIEWER' }, { name: 'x', role: 'ROOT' }, { name: 'x', role: 'VIEWER', expiresInDays: 0 }]) {
      expect((await engineer.ctx.post('organization/api-tokens', { data })).status()).toBe(400);
    }
    expect((await viewer.ctx.post('organization/api-tokens', { data: { name: 'x', role: 'VIEWER' } })).status()).toBe(403);
  });

  test('apiToken_visibility_isOwnTokensOrWholeOrganizationForAdmins', async () => {
    const mine = await apiToken(engineer, 'VIEWER');
    const admins = await apiToken(admin, 'VIEWER');
    const idsFor = async (user: Member) =>
      ((await (await user.ctx.get('organization/api-tokens')).json()) as { id: string }[]).map((t) => t.id);

    expect(await idsFor(engineer)).toContain(mine.id);
    expect(await idsFor(engineer)).not.toContain(admins.id);
    expect(await idsFor(admin)).toEqual(expect.arrayContaining([mine.id, admins.id]));
    expect(await idsFor(other)).toEqual([]);

    expect((await engineer.ctx.delete(`organization/api-tokens/${admins.id}`)).status()).toBe(404);
    expect((await other.ctx.delete(`organization/api-tokens/${mine.id}`)).status()).toBe(404);
    expect((await admin.ctx.delete(`organization/api-tokens/${mine.id}`)).status()).toBe(204);
  });
});

test.describe('Password and sessions', () => {
  test('changePassword_correctCurrent_endsOtherSessionsAndReturnsANewOne', async () => {
    const user = await member('changer', 'VIEWER');
    const newPassword = 'Another-Passw0rd';

    const res = await user.ctx.post('auth/change-password', { data: { currentPassword: PASSWORD, newPassword } });

    expect(res.status()).toBe(200);
    const { token } = await res.json();
    expect((await user.ctx.get('auth/me')).status()).toBe(401);
    expect((await (await client(token)).get('auth/me')).status()).toBe(200);
    expect((await anon.post('auth/login', { data: { email: user.email, password: PASSWORD } })).status()).toBe(401);
    expect((await anon.post('auth/login', { data: { email: user.email, password: newPassword } })).status()).toBe(200);
    expect(await auditActions(user.id)).toEqual(['user.password_changed']);
  });

  test('changePassword_invalidInput_answers400AndKeepsTheSession', async () => {
    const change = (currentPassword: string, newPassword: string) =>
      viewer.ctx.post('auth/change-password', { data: { currentPassword, newPassword } });

    const wrong = await change('not-my-password', 'Another-Passw0rd');
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).details).toEqual({ currentPassword: ['Current password is incorrect'] });
    for (const password of [PASSWORD, 'short', 'qwerty123', viewer.email]) {
      const res = await change(PASSWORD, password);
      expect(res.status(), password).toBe(400);
      expect((await res.json()).details.newPassword, password).toHaveLength(1);
    }
    expect((await viewer.ctx.get('auth/me')).status()).toBe(200);
    expect((await anon.post('auth/change-password', { data: {} })).status()).toBe(401);
  });

  test('changePassword_tooManyWrongGuesses_answers429', async () => {
    const user = await member('guessed', 'VIEWER');
    const guess = () => user.ctx.post('auth/change-password', { data: { currentPassword: '', newPassword: '' } });

    for (let attempt = 0; attempt < 10; attempt++) expect((await guess()).status()).toBe(400);
    expect((await guess()).status()).toBe(429);
  });

  test('logoutAll_session_endsEverySessionAtOnce', async () => {
    const user = await member('leaving', 'VIEWER');
    const login = await anon.post('auth/login', { data: { email: user.email, password: PASSWORD } });
    const second = await client((await login.json()).token);

    expect((await user.ctx.post('auth/logout-all')).status()).toBe(204);

    // Exact to the millisecond: also sessions from the same second are gone.
    expect((await user.ctx.get('auth/me')).status()).toBe(401);
    expect((await second.get('auth/me')).status()).toBe(401);
    expect((await anon.post('auth/login', { data: { email: user.email, password: PASSWORD } })).status()).toBe(200);
    expect(await auditActions(user.id)).toEqual(['user.signed_out_everywhere']);
  });

  test('resetPassword_sameTokenInParallel_succeedsOnce', async () => {
    const user = await member('resetter', 'VIEWER');
    const token = `parallel-reset-${runId}`;
    await prisma.user.update({ where: { id: user.id }, data: { resetToken: sha256(token), resetTokenExpiry: new Date(Date.now() + 60_000) } });
    const reset = (suffix: number) => anon.post('auth/reset-password', { data: { token, newPassword: `Parallel-Pass-${suffix}` } });

    const statuses = (await Promise.all([reset(1), reset(2), reset(3)])).map((res) => res.status()).sort();

    expect(statuses).toEqual([200, 400, 400]);
    expect(await auditActions(user.id)).toEqual(['user.password_reset']);
  });

  test('register_weakPassword_answers400', async () => {
    const email = emailOf('weakreg');
    for (const password of ['password123', email, 'é'.repeat(40)]) {
      const res = await anon.post('auth/register', { data: { email, password, firstName: 'W', lastName: 'P', organizationName: `${ORG_PREFIX} weak` } });
      expect(res.status(), password).toBe(400);
      expect(Object.keys((await res.json()).details)).toEqual(['password']);
    }
  });
});

test('names_overTheLimit_answer400OnRegistrationAndAcceptance', async () => {
  const tooLong = { firstName: 'f'.repeat(51), lastName: 'l'.repeat(51), password: PASSWORD };
  const { token } = await invite('longname');

  const registered = await anon.post('auth/register', { data: { ...tooLong, email: emailOf('long'), organizationName: 'o'.repeat(101) } });
  const accepted = await anon.post('invitations/accept', { data: { ...tooLong, token } });

  expect(registered.status()).toBe(400);
  expect(Object.keys((await registered.json()).details).sort()).toEqual(['firstName', 'lastName', 'organizationName']);
  expect(accepted.status()).toBe(400);
  expect(Object.keys((await accepted.json()).details).sort()).toEqual(['firstName', 'lastName']);
});

test.describe('Audit log', () => {
  const query = (params: Record<string, string>) => `organization/audit-logs?${new URLSearchParams(params)}`;

  test('auditLog_roleChange_isRecordedAndFilterable', async () => {
    const before = new Date().toISOString();
    await admin.ctx.patch(`organization/users/${viewer.id}/role`, { data: { role: 'QA_ENGINEER' } });
    await admin.ctx.patch(`organization/users/${viewer.id}/role`, { data: { role: 'QA_ENGINEER' } }); // no change, no entry
    await admin.ctx.patch(`organization/users/${viewer.id}/role`, { data: { role: 'VIEWER' } });

    const res = await admin.ctx.get(query({ entityType: 'User', userId: admin.id, from: before, limit: '1' }));

    expect(res.status()).toBe(200);
    expect(res.headers()['x-total-count']).toBe('2');
    const [latest, ...rest] = await res.json();
    expect(rest).toEqual([]);
    expect(latest).toMatchObject({
      action: 'user.role_changed',
      entityId: viewer.id,
      user: { id: admin.id, email: admin.email },
      details: { email: viewer.email, role: { from: 'QA_ENGINEER', to: 'VIEWER' } },
    });
    const next = await (await admin.ctx.get(query({ entityType: 'User', userId: admin.id, from: before, limit: '1', offset: '1' }))).json();
    expect(next[0].details.role).toEqual({ from: 'VIEWER', to: 'QA_ENGINEER' });
    expect(await (await admin.ctx.get(query({ to: '2020-01-01T00:00:00Z' }))).json()).toEqual([]);
  });

  test('auditLog_projectFilter_returnsOnlyThatProject', async () => {
    const entry = { action: 'defect.updated', entityType: 'Defect', userId: admin.id, organizationId: orgId };
    await prisma.auditLog.createMany({ data: [{ ...entry, entityId: 'd1', projectId: 'p1' }, { ...entry, entityId: 'd2', projectId: 'p2' }] });

    const entries = await (await admin.ctx.get(query({ projectId: 'p1' }))).json();

    expect(entries.map((e: { entityId: string }) => e.entityId)).toEqual(['d1']);
    expect(await (await admin.ctx.get('organization/audit-logs/entity-types')).json()).toEqual(expect.arrayContaining(['Defect', 'User']));
  });

  test('auditLog_otherRolesTenantsAndInvalidQueries_areRefused', async () => {
    for (const user of [engineer, viewer]) {
      expect((await user.ctx.get('organization/audit-logs')).status()).toBe(403);
      expect((await user.ctx.get('organization/audit-logs/entity-types')).status()).toBe(403);
    }
    expect((await anon.get('organization/audit-logs')).status()).toBe(401);
    expect(await (await other.ctx.get(query({ userId: admin.id }))).json()).toEqual([]);

    const invalid: Record<string, string>[] = [
      { limit: '0' }, { limit: '201' }, { offset: '-1' }, { from: 'yesterday' },
      { from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' },
    ];
    for (const params of invalid) expect((await admin.ctx.get(query(params))).status(), JSON.stringify(params)).toBe(400);
  });
});
