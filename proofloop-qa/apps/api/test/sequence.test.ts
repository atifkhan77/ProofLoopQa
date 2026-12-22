import { describe, expect, it } from 'vitest';
import { nextSequentialId } from '../src/utils/sequence';

describe('nextSequentialId', () => {
  it.each([
    ['noExistingIds_startsAtOne', [], 'TC-001'],
    ['gapFromDeletedRow_continuesAfterHighest', ['TC-001', 'TC-007'], 'TC-008'],
    ['foreignFormats_areIgnored', ['LOGIN-9', 'TC-x', 'TC-002'], 'TC-003'],
    ['moreThanThreeDigits_isNotTruncated', ['TC-999'], 'TC-1000'],
  ])('nextSequentialId_%s', (_name, existing, expected) => {
    expect(nextSequentialId('TC', existing)).toBe(expected);
  });
});
