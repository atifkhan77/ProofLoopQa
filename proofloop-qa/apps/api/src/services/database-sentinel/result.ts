import { TargetError } from './errors';

/** One row as produced by the wrapper query in executor.ts. */
export interface RawRow {
  /** JSON text of the row, or null when it did not fit in the size limit. */
  body: string | null;
  /** Number of columns, duplicates included. */
  keys: number;
}

export type ResultRow = Record<string, unknown>;

export interface QueryResult {
  fields: string[];
  rows: ResultRow[];
  /** True when rows were left out because of the row or size limit. */
  truncated: boolean;
}

// Strings are matched first, so digits inside them are never touched.
const STRING_OR_NUMBER = /"(?:[^"\\]+|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** JSON.parse, except that numbers a double cannot hold exactly (bigint, numeric) become strings. */
export function parseLosslessJson(text: string): unknown {
  return JSON.parse(text.replace(STRING_OR_NUMBER, (match) => (match[0] === '"' || String(Number(match)) === match ? match : `"${match}"`)));
}

/** `raw` may hold one row more than `maxRows`, which only signals that there are more. */
export function buildResult(raw: RawRow[], maxRows: number): QueryResult {
  const rows: ResultRow[] = [];
  for (const { body, keys } of raw.slice(0, maxRows)) {
    if (body === null) break;
    const row = parseLosslessJson(body) as ResultRow;
    if (Object.keys(row).length !== keys) throw new TargetError('Two result columns have the same name. Give them different names with AS.');
    rows.push(row);
  }
  return { fields: rows.length > 0 ? Object.keys(rows[0]) : [], rows, truncated: rows.length < raw.length };
}
