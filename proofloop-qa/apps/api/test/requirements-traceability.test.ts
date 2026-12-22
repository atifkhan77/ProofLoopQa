import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../src/services/requirements/csv';
import { coveragePercent } from '../src/services/requirements/traceability.service';

describe('csvCell', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+49 30', "'+49 30"],
    ['-2', "'-2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['  =cmd()', "'  =cmd()"],
    ['\t=1', "'\t=1"],
    ['=HYPERLINK("http://x","y")', '"\'=HYPERLINK(""http://x"",""y"")"'],
  ])('csvCell_formulaStart_%j_isNeutralised', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it.each([
    ['plain', 'plain'],
    ['a=b', 'a=b'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['two\nlines', '"two\nlines"'],
    [null, ''],
    [0, '0'],
  ])('csvCell_ordinaryValue_%j_isQuotedOnlyWhenNeeded', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });
});

it('toCsv_headerAndRows_usesCrlf', () => {
  expect(toCsv(['a', 'b'], [[1, null]])).toBe('a,b\r\n1,\r\n');
});

it.each([
  [0, 0, null],
  [3, 1, 66],
  [200, 1, 99],
  [4, 0, 100],
])('coveragePercent_%i_total_%i_uncovered_is_%s', (total, uncovered, expected) => {
  expect(coveragePercent(total, uncovered)).toBe(expected);
});
