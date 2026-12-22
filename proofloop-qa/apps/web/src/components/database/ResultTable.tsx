import type { SentinelQueryResult } from '@/lib/api/database-sentinel';
import { cellText, panelClass } from './check-display';
import { EmptyState } from './Notice';

export default function ResultTable({ result }: { result: SentinelQueryResult }) {
  const { rows, fields, rowCount, truncated, durationMs, environmentName } = result;
  return (
    <section aria-label="Query results" className={`${panelClass} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Query results</h2>
        <p role="status" className="text-xs text-muted-foreground">
          {rowCount} {rowCount === 1 ? 'row' : 'rows'} from {environmentName} in {durationMs} ms
        </p>
      </div>
      {truncated && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {rowCount === 0
            ? 'The first row is larger than the size limit. Select fewer or shorter columns.'
            : `Only the first ${rowCount} rows are shown. Add a WHERE clause or an aggregate to narrow the result.`}
        </p>
      )}
      {rows.length === 0 ? (
        !truncated && <EmptyState>The query returned no rows.</EmptyState>
      ) : (
        <div className="max-h-[32rem] overflow-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label="Result rows">
          <table className="min-w-full divide-y divide-border text-xs">
            <thead className="sticky top-0 bg-sidebar-accent">
              <tr>
                {fields.map((field) => (
                  <th key={field} scope="col" className="px-4 py-2 text-left font-mono font-semibold text-sidebar-foreground">
                    {field}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-background">
              {rows.map((row, index) => (
                <tr key={index}>
                  {fields.map((field) => (
                    <td
                      key={field}
                      title={cellText(row[field])}
                      className={`max-w-md truncate px-4 py-2 font-mono ${row[field] === null ? 'italic text-muted-foreground' : 'text-foreground'}`}
                    >
                      {cellText(row[field])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
