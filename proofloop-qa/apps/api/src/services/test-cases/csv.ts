/** RFC 4180 reader and writer. Pure functions, no knowledge of test cases. */

export interface CsvRecord {
  /** 1-based line of the file on which the record starts (quoted fields may span lines). */
  line: number;
  fields: string[];
}

export type CsvParseResult = { ok: true; records: CsvRecord[] } | { ok: false; line: number; message: string };

const BOM = '\uFEFF';

class CsvSyntaxError extends Error {
  constructor(readonly line: number, message: string) {
    super(message);
  }
}

/** Cursor over the text that keeps the line number. */
class Reader {
  line = 1;
  constructor(private readonly text: string, private index: number) {}

  get done() {
    return this.index >= this.text.length;
  }

  peek(offset = 0) {
    return this.text[this.index + offset];
  }

  /** Consumes one character; CRLF counts as a single line break. */
  next() {
    const char = this.text[this.index++];
    if (char === '\n' || (char === '\r' && this.peek() !== '\n')) this.line++;
    return char;
  }
}

function readQuoted(reader: Reader): string {
  const startLine = reader.line;
  let value = '';
  reader.next(); // opening quote
  while (!reader.done) {
    const char = reader.next();
    if (char !== '"') {
      value += char;
    } else if (reader.peek() === '"') {
      value += reader.next();
    } else {
      if (!reader.done && !/[,\r\n]/.test(reader.peek())) {
        throw new CsvSyntaxError(reader.line, 'Unexpected text after a closing quote');
      }
      return value;
    }
  }
  throw new CsvSyntaxError(startLine, 'A quoted field is never closed');
}

function readPlain(reader: Reader): string {
  let value = '';
  while (!reader.done && !/[,\r\n]/.test(reader.peek())) {
    if (reader.peek() === '"') throw new CsvSyntaxError(reader.line, 'A field that contains quotes must be quoted');
    value += reader.next();
  }
  return value;
}

function readRecord(reader: Reader): CsvRecord {
  const record: CsvRecord = { line: reader.line, fields: [] };
  for (;;) {
    record.fields.push(reader.peek() === '"' ? readQuoted(reader) : readPlain(reader));
    if (reader.done) return record;
    const separator = reader.next();
    if (separator === ',') continue;
    if (separator === '\r' && reader.peek() === '\n') reader.next();
    return record;
  }
}

/**
 * Accepts CRLF, LF and CR line endings and an optional byte order mark. The line break after the
 * last record is optional; an empty line elsewhere is a record with one empty field.
 */
export function parseCsv(text: string): CsvParseResult {
  const reader = new Reader(text, text.startsWith(BOM) ? 1 : 0);
  const records: CsvRecord[] = [];
  try {
    while (!reader.done) records.push(readRecord(reader));
  } catch (error) {
    if (error instanceof CsvSyntaxError) return { ok: false, line: error.line, message: error.message };
    throw error;
  }
  return { ok: true, records };
}

// Spreadsheets run cells that start with these characters (full-width forms included) as formulas.
const FORMULA_START = '[=+\\-@\\t\\r\\n\\uFF1D\\uFF0B\\uFF0D\\uFF20]';
const NEEDS_ESCAPE = new RegExp(`^'*${FORMULA_START}`);
const IS_ESCAPED = new RegExp(`^'+${FORMULA_START}`);

/** Prefixes "'" so a spreadsheet shows the text instead of running it. Reversed by unescapeFormula. */
export const escapeFormula = (value: string): string => (NEEDS_ESCAPE.test(value) ? `'${value}` : value);

/** Removes the one "'" that escapeFormula added. */
export const unescapeFormula = (value: string): string => (IS_ESCAPED.test(value) ? value.slice(1) : value);

const quote = (value: string) => (/[",;\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** CSV text with CRLF line endings and a byte order mark, without which Excel misreads UTF-8. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return BOM + rows.map((row) => `${row.map((field) => quote(escapeFormula(field))).join(',')}\r\n`).join('');
}
