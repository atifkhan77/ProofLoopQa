import type { ReactNode } from 'react';

export interface TableRow {
  key: string;
  cells: ReactNode[];
}

interface ReportTableProps {
  caption: string;
  head: string[];
  rows: TableRow[];
  empty?: string;
  /** Number of leading text columns; the others are right-aligned numbers. */
  textColumns?: number;
}

/** The first cell of each row is its header. The region is focusable, so that it scrolls with the keyboard. */
export default function ReportTable({ caption, head, rows, empty = 'No data', textColumns = 1 }: ReportTableProps) {
  const align = (index: number) => (index < textColumns ? 'text-left' : 'text-right tabular-nums');
  return (
    <div className="report-scroll max-h-[32rem] overflow-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full text-sm text-foreground" aria-label={caption}>
        <thead className="border-b border-border bg-sidebar-accent text-xs text-sidebar-foreground">
          <tr>
            {head.map((name, index) => (
              <th key={name} scope="col" className={`px-2 py-2 sm:px-3 font-semibold ${align(index)}`}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.length === 0 && (
            <tr>
              <td colSpan={head.length} className="px-3 py-6 text-center text-sidebar-foreground">{empty}</td>
            </tr>
          )}
          {rows.map(({ key, cells: [first, ...rest] }) => (
            <tr key={key}>
              <th scope="row" className="px-2 py-2 sm:px-3 text-left font-medium">{first}</th>
              {rest.map((cell, index) => (
                <td key={head[index + 1]} className={`px-2 py-2 sm:px-3 ${align(index + 1)}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
