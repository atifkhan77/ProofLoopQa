import { useCallback, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDatabaseSchema, type SchemaTable } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { inputClass, labelClass, panelClass } from './check-display';
import { EmptyState, Loading, Notice } from './Notice';
import { useLoad } from './use-load';

interface SchemaBrowserProps {
  environmentId: string;
  onQueryTable: (table: SchemaTable) => void;
}

const matches = (table: SchemaTable, text: string) =>
  [`${table.schema}.${table.table}`, ...table.columns.map((column) => column.name)].some((name) => name.toLowerCase().includes(text));

export default function SchemaBrowser({ environmentId, onQueryTable }: SchemaBrowserProps) {
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState('');
  const load = useCallback(() => getDatabaseSchema(environmentId), [environmentId]);
  const { data, error, isLoading } = useLoad(load, version);
  const tables = data?.tables.filter((table) => matches(table, filter.trim().toLowerCase())) ?? [];

  return (
    <section aria-label="Schema browser" className={`${panelClass} space-y-4`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-sm">
          <label htmlFor="schema-filter" className={labelClass}>
            Find a table or column
          </label>
          <input id="schema-filter" type="search" value={filter} onChange={(event) => setFilter(event.target.value)} className={inputClass} />
        </div>
        <Button variant="outline" size="sm" onClick={() => setVersion((current) => current + 1)} disabled={isLoading}>
          <RefreshCw className={isLoading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
        </Button>
      </div>
      {error !== null && <Notice tone="error">{getApiErrorMessage(error, 'Failed to read the schema')}</Notice>}
      {!data && isLoading && <Loading label="Reading the schema..." />}
      {data?.truncated && <p className="text-sm text-muted-foreground">The database is large: only the first tables are listed.</p>}
      {data && tables.length === 0 && (
        <EmptyState>{data.tables.length === 0 ? 'The connection’s user cannot see any tables.' : 'No table or column matches.'}</EmptyState>
      )}
      <ul className="space-y-2">
        {tables.map((table) => (
          <li key={`${table.schema}.${table.table}`} className="rounded-lg border border-border bg-background">
            <details>
              <summary className="cursor-pointer break-all px-4 py-3 font-mono text-sm text-foreground">
                {table.schema}.{table.table}{' '}
                <span className="font-sans text-xs text-muted-foreground">
                  {table.type === 'VIEW' ? 'view, ' : ''}
                  {table.columns.length} columns
                </span>
              </summary>
              <div className="space-y-3 border-t border-border px-4 py-3">
                <ul className="space-y-1 text-xs">
                  {table.columns.map((column) => (
                    <li key={column.name} className="flex flex-wrap gap-x-3">
                      <span className="font-mono text-foreground">{column.name}</span>
                      <span className="text-muted-foreground">
                        {column.dataType}
                        {column.nullable ? '' : ', required'}
                      </span>
                    </li>
                  ))}
                </ul>
                <Button variant="outline" size="sm" onClick={() => onQueryTable(table)}>
                  Query this table
                </Button>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
