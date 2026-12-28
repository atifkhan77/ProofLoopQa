import { useState } from 'react';
import { CheckCircle2, CircleDashed, FileQuestion, Search, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RequirementReportItem } from '@/lib/api/reports';
import { filterRequirements, requirementState, STATE_LABELS, type RequirementFilter, type RequirementState } from './report-format';
import ReportTable from './ReportTable';

const PAGE_SIZE = 50;

const FILTERS: { key: RequirementFilter; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'NO_TESTS', label: STATE_LABELS.NO_TESTS },
  { key: 'NOT_EXECUTED', label: STATE_LABELS.NOT_EXECUTED },
  { key: 'FAILING', label: STATE_LABELS.FAILING },
  { key: 'PASSING', label: STATE_LABELS.PASSING },
  { key: 'BLOCKED', label: 'Critical defect' },
];

const STATE_ICONS: Record<RequirementState, { icon: typeof Search; color: string }> = {
  NO_TESTS: { icon: FileQuestion, color: 'text-sidebar-foreground' },
  NOT_EXECUTED: { icon: CircleDashed, color: 'text-sidebar-foreground' },
  FAILING: { icon: XCircle, color: 'text-(--viz-bad)' },
  PASSING: { icon: CheckCircle2, color: 'text-(--viz-good)' },
};

function StateLabel({ state }: { state: RequirementState }) {
  const { icon: Icon, color } = STATE_ICONS[state];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className={`h-4 w-4 ${color}`} aria-hidden="true" /> {STATE_LABELS[state]}
    </span>
  );
}

const toRow = (row: RequirementReportItem) => ({
  key: row.id,
  cells: [
    <span key="id" className="whitespace-nowrap">{row.reqId}</span>, row.title, row.moduleName, <StateLabel key="state" state={requirementState(row)} />,
    row.testCaseCount, row.executedCaseCount, row.passedCaseCount, row.criticalBugsCount,
  ],
});

interface RequirementTableProps {
  requirements: RequirementReportItem[];
  total: number;
  isTruncated: boolean;
}

export default function RequirementTable({ requirements, total, isTruncated }: RequirementTableProps) {
  const [filter, setFilter] = useState<RequirementFilter>('ALL');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const matches = filterRequirements(requirements, filter, search);
  const shown = matches.slice(0, limit);

  return (
    <div className="space-y-3">
      <div className="report-screen-only flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-sidebar-foreground" aria-hidden="true" />
          <input
            type="search"
            placeholder="Search requirements..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search requirements"
            className="w-full rounded-md border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-sidebar-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div role="group" aria-label="Requirement state" className="flex flex-wrap gap-2">
          {FILTERS.map(({ key, label }) => (
            <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} ({filterRequirements(requirements, key, '').length})
            </Button>
          ))}
        </div>
      </div>
      {isTruncated && (
        <p className="text-sm font-medium text-foreground">
          This list and its filters hold only the first {requirements.length} of {total} requirements. The rates above cover all of them.
        </p>
      )}
      <ReportTable
        caption="Requirements"
        head={['ID', 'Title', 'Module', 'State', 'Test cases', 'Executed', 'Passed', 'Critical defects']}
        textColumns={4}
        rows={shown.map(toRow)}
        empty={requirements.length === 0 ? 'There are no requirements.' : 'No requirements match the selected filter.'}
      />
      {shown.length < matches.length && (
        <div className="flex items-center gap-3 text-sm text-sidebar-foreground">
          <span>Showing {shown.length} of {matches.length} requirements</span>
          <Button variant="outline" size="sm" className="report-screen-only" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</Button>
        </div>
      )}
    </div>
  );
}
