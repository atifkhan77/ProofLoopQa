import { PrismaClient } from '@proofloop/prisma';
import { assertSafeConnection, decryptConnection, driverUrl } from './connection';
import { toTargetError } from './driver-errors';
import type { RowCount } from './expectations';
import { buildResult, type QueryResult, type RawRow } from './result';

export const MAX_ROWS = 100;
export const MAX_RESULT_BYTES = 1_000_000;
const STATEMENT_TIMEOUT_MS = 5000;

export interface Limits {
  maxRows: number;
  maxBytes: number;
}

/** Read access to one target database. Every method runs in its own READ ONLY transaction. */
export interface TargetDatabase {
  /** `sql` must be free of a trailing semicolon; values go to `params` as $1, $2, ... */
  select(sql: string, params?: string[], limits?: Limits): Promise<QueryResult>;
  explain(sql: string): Promise<QueryResult>;
  count(sql: string, cap: number | null): Promise<RowCount>;
}

/**
 * Applies both limits inside the target database, so an oversized result never reaches this
 * process. JSON text covers every column type, including those the driver cannot decode.
 * One row more than the limit is requested to learn whether there are more.
 */
const limitedQuery = (sql: string, { maxRows, maxBytes }: Limits) => `
SELECT CASE WHEN total <= ${maxBytes} THEN body END AS body, keys
FROM (
  SELECT body, keys, row_number() OVER () AS row_no,
         sum(octet_length(body)) OVER (ROWS UNBOUNDED PRECEDING) AS total
  FROM (
    SELECT json_row::text AS body, (SELECT count(*) FROM json_object_keys(json_row))::int AS keys
    FROM (
      SELECT row_to_json(sentinel_row) AS json_row
      FROM (SELECT * FROM (
${sql}
) AS sentinel_source LIMIT ${maxRows + 1}) AS sentinel_row
      OFFSET 0
    ) AS as_json
    OFFSET 0
  ) AS as_text
) AS measured
ORDER BY row_no`;

/** The newline ends a trailing "--" comment in the user's query. */
const countQuery = (sql: string, cap: number | null) =>
  `SELECT count(*)::text AS total FROM (SELECT * FROM (\n${sql}\n) AS sentinel_source${cap === null ? '' : ` LIMIT ${cap + 1}`}) AS sentinel_row`;

function targetDatabase(client: PrismaClient, connectionString: string): TargetDatabase {
  /**
   * The READ ONLY transaction is the actual guarantee that nothing is written. The driver uses
   * prepared statements, which hold one command, so a query cannot append COMMIT.
   */
  const readOnly = async <T>(sql: string, params: string[] = []): Promise<T> => {
    try {
      const results = await client.$transaction([
        client.$executeRawUnsafe('SET TRANSACTION READ ONLY'),
        client.$executeRawUnsafe(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`),
        // The query guard reads backslashes the standard way; the server must agree.
        client.$executeRawUnsafe('SET LOCAL standard_conforming_strings = on'),
        client.$queryRawUnsafe<T>(sql, ...params),
      ]);
      return results[3] as T;
    } catch (error) {
      throw toTargetError(error, connectionString);
    }
  };

  return {
    async select(sql, params, limits = { maxRows: MAX_ROWS, maxBytes: MAX_RESULT_BYTES }) {
      return buildResult(await readOnly<RawRow[]>(limitedQuery(sql, limits), params), limits.maxRows);
    },
    // EXPLAIN cannot be wrapped in a subquery. Its size depends on the query text, not on the data.
    async explain(sql) {
      const plan = await readOnly<Array<Record<string, unknown>>>(sql);
      const rows = plan.slice(0, MAX_ROWS);
      return { fields: rows.length > 0 ? Object.keys(rows[0]) : [], rows, truncated: plan.length > rows.length };
    },
    async count(sql, cap) {
      const [{ total }] = await readOnly<Array<{ total: string }>>(countQuery(sql, cap));
      const found = Number(total);
      return cap !== null && found > cap ? { count: cap, capped: true } : { count: found, capped: false };
    },
  };
}

/** Decrypts the stored connection, checks its host again (DNS may have changed) and connects. */
export async function withTargetDatabase<T>(storedConnection: string, use: (target: TargetDatabase) => Promise<T>): Promise<T> {
  const connectionString = decryptConnection(storedConnection);
  await assertSafeConnection(connectionString);
  const client = new PrismaClient({ datasources: { db: { url: driverUrl(connectionString) } }, log: [] });
  try {
    return await use(targetDatabase(client, connectionString));
  } finally {
    await client.$disconnect().catch((error: Error) => console.error(`[database-sentinel] disconnect failed: ${error.name}`));
  }
}
