import { describe, expect, it } from 'vitest';
import { dayRangeToInstants } from '@/components/settings/audit-range';
import { rolesUpTo } from '@/components/settings/roles';
import { newPasswordSchema } from '@/lib/password-policy';

describe('dayRangeToInstants', () => {
  it('dayRangeToInstants_sameDay_coversThatWholeLocalDay', () => {
    const { from, to } = dayRangeToInstants('2026-12-31', '2026-12-31');

    expect(from).toBe(new Date(2026, 11, 31).toISOString());
    expect(to).toBe(new Date(2027, 0, 1).toISOString());
  });

  it('dayRangeToInstants_emptyDays_leavesTheRangeOpen', () => {
    expect(dayRangeToInstants('', '')).toEqual({ from: undefined, to: undefined });
  });
});

describe('rolesUpTo', () => {
  it('rolesUpTo_engineer_excludesHigherRoles', () => {
    expect(rolesUpTo('QA_ENGINEER')).toEqual(['QA_ENGINEER', 'VIEWER']);
    expect(rolesUpTo(undefined)).toEqual([]);
  });
});

describe('newPasswordSchema', () => {
  it('newPasswordSchema_limits_countCharactersAndBytes', () => {
    expect(newPasswordSchema.safeParse('Passw0rd!').success).toBe(true);
    expect(newPasswordSchema.safeParse('short').success).toBe(false);
    expect(newPasswordSchema.safeParse('é'.repeat(37)).success).toBe(false);
  });
});
