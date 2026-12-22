export interface TableRef {
  schema: string;
  table: string;
}

export type CheckTemplate =
  | { kind: 'ORPHANED_ROWS'; source: TableRef & { column: string }; parent: TableRef & { column: string } }
  | { kind: 'DUPLICATES'; source: TableRef & { columns: string[] } }
  | { kind: 'MISSING_VALUES'; source: TableRef & { column: string } };

export interface BuiltCheck {
  name: string;
  query: string;
  expectation: 'NO_ROWS';
}

export const quoteIdentifier = (name: string) => `"${name.replace(/"/g, '""')}"`;
const quoteTable = ({ schema, table }: TableRef) => `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;

/** Every table with the columns the template uses, for the existence check. */
export function referencedColumns(template: CheckTemplate): Array<TableRef & { column: string }> {
  if (template.kind === 'DUPLICATES') {
    const { schema, table, columns } = template.source;
    return columns.map((column) => ({ schema, table, column }));
  }
  return template.kind === 'ORPHANED_ROWS' ? [template.source, template.parent] : [template.source];
}

/** The query lists the offending rows, so an empty result means the data is clean. */
export function buildCheck(template: CheckTemplate): BuiltCheck {
  const from = quoteTable(template.source);
  const { table } = template.source;
  switch (template.kind) {
    case 'ORPHANED_ROWS': {
      const child = quoteIdentifier(template.source.column);
      const parent = quoteIdentifier(template.parent.column);
      return {
        name: `${table}.${template.source.column} without ${template.parent.table}`,
        query: [
          'SELECT child.*',
          `FROM ${from} AS child`,
          `WHERE child.${child} IS NOT NULL`,
          `  AND NOT EXISTS (SELECT 1 FROM ${quoteTable(template.parent)} AS parent WHERE parent.${parent} = child.${child})`,
        ].join('\n'),
        expectation: 'NO_ROWS',
      };
    }
    case 'DUPLICATES': {
      const columns = template.source.columns.map(quoteIdentifier);
      return {
        name: `Duplicate ${table} by ${template.source.columns.join(', ')}`,
        query: [
          `SELECT ${columns.join(', ')}, count(*) AS duplicate_count`,
          `FROM ${from}`,
          // Same rule as a UNIQUE constraint: rows with a NULL never count as duplicates.
          `WHERE ${columns.map((column) => `${column} IS NOT NULL`).join(' AND ')}`,
          `GROUP BY ${columns.join(', ')}`,
          'HAVING count(*) > 1',
        ].join('\n'),
        expectation: 'NO_ROWS',
      };
    }
    case 'MISSING_VALUES':
      return {
        name: `${table}.${template.source.column} is missing`,
        query: `SELECT *\nFROM ${from}\nWHERE ${quoteIdentifier(template.source.column)} IS NULL`,
        expectation: 'NO_ROWS',
      };
  }
}
