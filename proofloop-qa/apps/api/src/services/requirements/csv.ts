/** Leading characters (after optional whitespace) that make a spreadsheet read a cell as a formula. */
const FORMULA_START = /^\s*[=+\-@]|^[\t\r\n]/;

/** Quotes a value for CSV and neutralises formula injection by prefixing risky cells with an apostrophe. */
export function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export type CsvRow = ReadonlyArray<string | number | null | undefined>;

/** RFC 4180 document (CRLF line ends). */
export function toCsv(header: readonly string[], rows: readonly CsvRow[]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
