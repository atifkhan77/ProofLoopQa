import { buildCheck, referencedColumns, type BuiltCheck, type CheckTemplate, type TableRef } from './check-templates';
import type { TargetDatabase } from './executor';

const SCHEMA_LIMITS = { maxRows: 5000, maxBytes: 2_000_000 };

export interface TableInfo extends TableRef {
  type: 'TABLE' | 'VIEW';
  columns: Array<{ name: string; dataType: string; nullable: boolean }>;
}

export interface SchemaInfo {
  tables: TableInfo[];
  /** True when the database has more columns than the browser shows. */
  truncated: boolean;
}

interface ColumnRow {
  schema: string;
  table: string;
  table_type: string;
  column: string;
  data_type: string;
  nullable: boolean;
}

// information_schema lists only what the connection's user may access.
const COLUMNS_SQL = `
SELECT c.table_schema::text AS "schema", c.table_name::text AS "table", t.table_type::text AS table_type,
       c.column_name::text AS "column", c.data_type::text AS data_type, c.is_nullable = 'YES' AS nullable
FROM information_schema.columns c
JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')`;
const COLUMNS_ORDER = 'ORDER BY 1, 2, c.ordinal_position';

export function groupByTable(rows: ColumnRow[]): TableInfo[] {
  const tables = new Map<string, TableInfo>();
  for (const row of rows) {
    const key = JSON.stringify([row.schema, row.table]);
    const table = tables.get(key) ?? { schema: row.schema, table: row.table, type: row.table_type === 'VIEW' ? 'VIEW' : 'TABLE', columns: [] };
    table.columns.push({ name: row.column, dataType: row.data_type, nullable: row.nullable });
    tables.set(key, table);
  }
  return [...tables.values()];
}

export async function readSchema(target: TargetDatabase): Promise<SchemaInfo> {
  const { rows, truncated } = await target.select(`${COLUMNS_SQL}\n${COLUMNS_ORDER}`, [], SCHEMA_LIMITS);
  return { tables: groupByTable(rows as unknown as ColumnRow[]), truncated };
}

async function tableColumns(target: TargetDatabase, { schema, table }: TableRef): Promise<Set<string>> {
  const sql = `${COLUMNS_SQL} AND c.table_schema::text = $1::text AND c.table_name::text = $2::text\n${COLUMNS_ORDER}`;
  const { rows } = await target.select(sql, [schema, table], SCHEMA_LIMITS);
  return new Set(rows.map((row) => String(row.column)));
}

/** Builds the check only when every table and column exists in the target; otherwise names the missing one. */
export async function buildVerifiedCheck(target: TargetDatabase, template: CheckTemplate): Promise<{ check: BuiltCheck } | { missing: string }> {
  const known = new Map<string, Set<string>>();
  for (const reference of referencedColumns(template)) {
    const key = JSON.stringify([reference.schema, reference.table]);
    const columns = known.get(key) ?? (await tableColumns(target, reference));
    known.set(key, columns);
    if (!columns.has(reference.column)) return { missing: `${reference.schema}.${reference.table}.${reference.column}` };
  }
  return { check: buildCheck(template) };
}
