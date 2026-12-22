/**
 * Spreadsheets run cells that start with these characters as formulas (OWASP CSV injection),
 * including the full-width forms and after leading white space.
 */
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;

export function csvCell(value: string | Date | null | undefined): string {
  if (value === null || value === undefined) return '""';
  const text = value instanceof Date ? value.toISOString() : value;
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const csvRow = (cells: ReadonlyArray<string | Date | null | undefined>): string => `${cells.map(csvCell).join(',')}\r\n`;
