import { describe, expect, it } from 'vitest';
import { escapeFormula, parseCsv, toCsv, unescapeFormula } from '../src/services/test-cases/csv';

const fieldsOf = (text: string) => {
  const result = parseCsv(text);
  if (!result.ok) throw new Error(`line ${result.line}: ${result.message}`);
  return result.records.map((record) => record.fields);
};

describe('parseCsv', () => {
  it.each([
    ['plain fields', 'a,b\nc,d', [['a', 'b'], ['c', 'd']]],
    ['CRLF line endings', 'a,b\r\nc,d\r\n', [['a', 'b'], ['c', 'd']]],
    ['CR line endings', 'a\rb', [['a'], ['b']]],
    ['a final line break without an extra record', 'a\n', [['a']]],
    ['empty fields', ',a,\n', [['', 'a', '']]],
    ['an empty line as one empty field', 'a\n\nb', [['a'], [''], ['b']]],
    ['commas inside quotes', '"a,b",c', [['a,b', 'c']]],
    ['doubled quotes', '"say ""hi""",""""', [['say "hi"', '"']]],
    ['an empty quoted field', '"",a', [['', 'a']]],
    ['LF inside quotes', '"a\nb",c', [['a\nb', 'c']]],
    ['CRLF inside quotes unchanged', '"a\r\nb"\r\nc', [['a\r\nb'], ['c']]],
    ['a byte order mark', '\uFEFFa,b', [['a', 'b']]],
    ['a byte order mark before a quote', '\uFEFF"a",b', [['a', 'b']]],
    ['spaces kept as data', ' a , b ', [[' a ', ' b ']]],
    ['a trailing comma at the end of the file', 'a,', [['a', '']]],
    ['an empty file', '', []],
  ])('parseCsv_with %s_returnsFields', (_name, text, expected) => {
    expect(fieldsOf(text)).toEqual(expected);
  });

  it('parseCsv_quotedFieldSpansLines_recordsKeepTheirFileLine', () => {
    const result = parseCsv('h\r\n"a\r\nb\nc"\r\nd\n');
    expect(result.ok && result.records.map((record) => record.line)).toEqual([1, 2, 5]);
  });

  it.each([
    ['unclosed quote', 'a\n"b\nc', 2, 'never closed'],
    ['text after a closing quote', 'a\n"b"c', 2, 'after a closing quote'],
    ['bare quote in a plain field', 'a\nb"c', 2, 'must be quoted'],
  ])('parseCsv_with %s_returnsLineAndMessage', (_name, text, line, message) => {
    const result = parseCsv(text);
    expect(result).toMatchObject({ ok: false, line });
    expect(!result.ok && result.message).toContain(message);
  });
});

describe('formula escaping', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx', '\uFF1D1', "'=1", "''=1"])('escapeFormula_dangerous %j_isQuotedAndReversible', (value) => {
    const escaped = escapeFormula(value);
    expect(escaped).toBe(`'${value}`);
    expect(unescapeFormula(escaped)).toBe(value);
  });

  it.each(['plain', "it's", "'quoted'", 'a=b', '', "'"])('escapeFormula_harmless %j_isUnchangedBothWays', (value) => {
    expect(escapeFormula(value)).toBe(value);
    expect(unescapeFormula(value)).toBe(value);
  });
});

describe('toCsv', () => {
  it('toCsv_specialCharacters_roundTripsThroughParser', () => {
    const rows = [['a,b', 'say "hi"', 'x\r\ny', ' padded ', '', 'ü;漢字']];
    expect(fieldsOf(toCsv(rows))).toEqual(rows);
  });

  it('toCsv_formulaWithQuotes_isEscapedInsideTheQuotes', () => {
    expect(toCsv([['=HYPERLINK("x")']])).toBe('\uFEFF"\'=HYPERLINK(""x"")"\r\n');
  });
});
