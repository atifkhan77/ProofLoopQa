import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { Risk } from '@/lib/api/risks';
import LevelBadge from './LevelBadge';
import { STATUS_LABEL } from './risk-display';

interface RiskTableProps {
  risks: Risk[];
  sort: string;
  order: string;
  onSort: (sort: string, order: string) => void;
  onOpen: (riskId: string) => void;
}

const COLUMNS: ReadonlyArray<{ label: string; sort?: string; firstOrder?: 'asc' | 'desc' }> = [
  { label: 'Level' },
  { label: 'Risk', sort: 'title', firstOrder: 'asc' },
  { label: 'Requirement', sort: 'requirement', firstOrder: 'asc' },
  { label: 'Status', sort: 'status', firstOrder: 'asc' },
  { label: 'Score', sort: 'score', firstOrder: 'desc' },
  { label: 'Residual' },
];

function SortIcon({ order }: { order: string | null }) {
  const Icon = order === null ? ArrowUpDown : order === 'asc' ? ArrowUp : ArrowDown;
  return <Icon className="h-3 w-3" aria-hidden="true" />;
}

function HeaderCell({ column, sort, order, onSort }: Pick<RiskTableProps, 'sort' | 'order' | 'onSort'> & { column: (typeof COLUMNS)[number] }) {
  const isSorted = column.sort === sort;
  const nextOrder = isSorted ? (order === 'asc' ? 'desc' : 'asc') : (column.firstOrder ?? 'asc');
  return (
    <th
      scope="col"
      aria-sort={isSorted ? (order === 'asc' ? 'ascending' : 'descending') : undefined}
      className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-sidebar-foreground"
    >
      {column.sort ? (
        <button type="button" onClick={() => onSort(column.sort!, nextOrder)} className="inline-flex items-center gap-1 uppercase hover:text-foreground">
          {column.label}
          <SortIcon order={isSorted ? order : null} />
        </button>
      ) : (
        column.label
      )}
    </th>
  );
}

function RiskRow({ risk, onOpen }: { risk: Risk; onOpen: RiskTableProps['onOpen'] }) {
  return (
    <tr className="transition-colors hover:bg-sidebar-accent/50">
      <td className="whitespace-nowrap px-4 py-4">
        <LevelBadge level={risk.level} />
      </td>
      <td className="px-4 py-4">
        <button type="button" onClick={() => onOpen(risk.id)} className="text-left text-sm font-medium text-foreground underline-offset-4 hover:underline">
          {risk.title}
        </button>
        <div className="mt-1 max-w-sm truncate text-sm text-sidebar-foreground" title={risk.description}>
          {risk.description}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-4">
        <div className="text-sm text-foreground">{risk.requirement.reqId}</div>
        <div className="max-w-[200px] truncate text-xs text-sidebar-foreground">{risk.requirement.title}</div>
      </td>
      <td className="whitespace-nowrap px-4 py-4 text-sm text-foreground">{STATUS_LABEL[risk.status]}</td>
      <td className="whitespace-nowrap px-4 py-4 tabular-nums">
        <div className="text-sm font-bold text-foreground">{risk.riskScore}</div>
        <div className="text-xs text-sidebar-foreground">
          P:{risk.probability} × I:{risk.impact}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-4 text-sm tabular-nums text-foreground">
        {risk.residualScore ?? <span className="text-sidebar-foreground">Not assessed</span>}
      </td>
    </tr>
  );
}

export default function RiskTable({ risks, sort, order, onSort, onOpen }: RiskTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm">
      <table aria-label="Risks" className="min-w-full divide-y divide-border">
        <thead className="bg-sidebar-accent">
          <tr>
            {COLUMNS.map((column) => (
              <HeaderCell key={column.label} column={column} sort={sort} order={order} onSort={onSort} />
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-sidebar">
          {risks.map((risk) => (
            <RiskRow key={risk.id} risk={risk} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
