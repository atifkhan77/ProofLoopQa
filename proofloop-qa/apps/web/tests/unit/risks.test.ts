import { describe, expect, it } from 'vitest';
import { HEAT_STEPS, heatStep } from '@/components/risks/heat-scale';
import { toNullableNumber } from '@/components/risks/risk-form';

describe('heatStep', () => {
  it.each([
    ['emptyCell_hasNoShade', 0, 10, null],
    ['oneOfMany_getsLightestShade', 1, 10, 0],
    ['fullestCell_getsStrongestShade', 10, 10, HEAT_STEPS.length - 1],
    ['onlyRisk_getsStrongestShade', 1, 1, HEAT_STEPS.length - 1],
  ])('heatStep_%s', (_name, count, highest, expected) => {
    expect(heatStep(count, highest)).toBe(expected);
  });
});

describe('toNullableNumber', () => {
  it.each([
    ['emptyInput_isNull', '', null],
    ['initialNull_staysNull', null, null],
    ['digits_areParsed', '4', 4],
  ])('toNullableNumber_%s', (_name, value, expected) => {
    expect(toNullableNumber(value)).toBe(expected);
  });
});
