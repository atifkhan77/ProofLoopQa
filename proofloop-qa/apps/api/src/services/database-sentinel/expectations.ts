export const EXPECTATIONS = ['NO_ROWS', 'HAS_ROWS', 'ROW_COUNT_EQUALS', 'SCALAR_EQUALS'] as const;
export type Expectation = (typeof EXPECTATIONS)[number];

/** ERROR means the check could not be evaluated; FAILED means the data is not as expected. */
export type CheckStatus = 'PASSED' | 'FAILED' | 'ERROR';

export interface Verdict {
  status: CheckStatus;
  message: string;
}

export interface RowCount {
  count: number;
  /** Counting stopped here: there may be more rows. */
  capped: boolean;
}

const MAX_SHOWN_VALUE = 200;
const WHOLE_NUMBER = /^\d{1,15}$/;

const verdict = (passed: boolean, message: string): Verdict => ({ status: passed ? 'PASSED' : 'FAILED', message });
const rowsText = ({ count, capped }: RowCount) => (capped ? `more than ${count} rows` : `${count} ${count === 1 ? 'row' : 'rows'}`);

/** Problem with the compared value, or null. */
export function expectedValueError(expectation: Expectation, expected: string | null | undefined): string | null {
  if (expectation === 'ROW_COUNT_EQUALS' && !WHOLE_NUMBER.test(expected ?? '')) return 'Enter the expected number of rows as a whole number';
  if (expectation === 'SCALAR_EQUALS' && (expected === null || expected === undefined)) return 'Enter the expected value';
  return null;
}

/** Decimal text without redundant zeros ("05.10" -> "5.1"), or null when it is not a plain decimal. */
function canonicalDecimal(text: string): string | null {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const whole = match[2].replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? '').replace(/0+$/, '');
  const digits = fraction ? `${whole}.${fraction}` : whole;
  return match[1] === '-' && digits !== '0' ? `-${digits}` : digits;
}

/** Numbers are compared by value without rounding, everything else as exact text. */
export function scalarEquals(actual: string, expected: string): boolean {
  if (actual === expected) return true;
  const number = canonicalDecimal(actual);
  return number !== null && number === canonicalDecimal(expected);
}

const scalarText = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
const shorten = (text: string) => (text.length > MAX_SHOWN_VALUE ? `${text.slice(0, MAX_SHOWN_VALUE)}...` : text);

export function evaluateRowCount(expectation: Exclude<Expectation, 'SCALAR_EQUALS'>, found: RowCount, expected: string | null): Verdict {
  switch (expectation) {
    case 'NO_ROWS':
      return verdict(found.count === 0, `Expected no rows, found ${rowsText(found)}`);
    case 'HAS_ROWS':
      return verdict(found.count > 0, found.count > 0 ? 'Found at least one row' : 'Expected at least one row, found none');
    case 'ROW_COUNT_EQUALS': {
      const problem = expectedValueError(expectation, expected);
      if (problem) return { status: 'ERROR', message: problem };
      return verdict(!found.capped && found.count === Number(expected), `Expected ${Number(expected)}, found ${rowsText(found)}`);
    }
  }
}

export function evaluateScalar(result: { rows: Array<Record<string, unknown>>; truncated: boolean }, expected: string | null): Verdict {
  const problem = expectedValueError('SCALAR_EQUALS', expected);
  if (problem) return { status: 'ERROR', message: problem };
  if (result.truncated && result.rows.length === 0) return { status: 'ERROR', message: 'The value is too large to compare' };
  const values = result.rows.length === 1 && !result.truncated ? Object.values(result.rows[0]) : [];
  if (values.length !== 1) return { status: 'ERROR', message: 'The query must return exactly one row with one column' };
  if (values[0] === null) return verdict(false, `Expected "${shorten(expected!)}", got NULL`);
  const actual = scalarText(values[0]);
  return verdict(scalarEquals(actual, expected!), `Expected "${shorten(expected!)}", got "${shorten(actual)}"`);
}
