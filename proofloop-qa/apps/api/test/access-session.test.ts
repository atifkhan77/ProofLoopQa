import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { isSessionRevoked, signSession, verifySession } from '../src/services/access/session';

const user = { id: 'u1', role: 'ADMIN', organizationId: 'o1' } as const;
const at = (ms: number) => new Date(Date.parse('2026-12-22T12:00:00.000Z') + ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at(300));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sessions', () => {
  it('isSessionRevoked_changeLaterInTheSameSecond_isTrue', () => {
    const claims = verifySession(signSession(user));

    expect(isSessionRevoked(claims, at(301))).toBe(true);
  });

  it('isSessionRevoked_sessionIssuedWithOrAfterTheChange_isFalse', () => {
    const claims = verifySession(signSession(user));

    expect(isSessionRevoked(claims, at(300))).toBe(false);
    expect(isSessionRevoked(claims, null)).toBe(false);
  });

  it('isSessionRevoked_olderTokenWithoutMilliseconds_comparesWholeSeconds', () => {
    const claims = verifySession(jwt.sign({ id: 'u1' }, config.jwtSecret));

    expect(isSessionRevoked(claims, at(900))).toBe(false);
    expect(isSessionRevoked(claims, at(1000))).toBe(true);
  });

  it('verifySession_otherAlgorithmOrMissingId_throws', () => {
    expect(() => verifySession(jwt.sign({ id: 'u1' }, config.jwtSecret, { algorithm: 'HS512' }))).toThrow();
    expect(() => verifySession(jwt.sign({}, config.jwtSecret))).toThrow('missing id');
  });
});
