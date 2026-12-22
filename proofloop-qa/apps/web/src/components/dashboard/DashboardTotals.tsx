import type { ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import type { DashboardTotals as Totals } from '@/lib/api/dashboard';
import { formatPercent } from './format';
import Meter from './Meter';

interface StatTileProps {
  label: string;
  value: string;
  hint: string;
  /** Marks a value that needs attention; the icon keeps it readable without colour. */
  isAlert?: boolean;
  children?: ReactNode;
}

function StatTile({ label, value, hint, isAlert = false, children }: StatTileProps) {
  return (
    <div className="flex flex-col rounded-xl border border-border bg-sidebar p-4 shadow-sm">
      <dt className="text-sm text-sidebar-foreground">{label}</dt>
      <dd className="mt-1 flex flex-1 flex-col gap-2">
        <span className="flex items-center gap-2 text-2xl font-semibold text-foreground">
          {value}
          {isAlert && <CircleAlert className="h-5 w-5 text-destructive" aria-hidden="true" />}
        </span>
        {children}
        <span className="text-xs text-sidebar-foreground">{hint}</span>
      </dd>
    </div>
  );
}

export default function DashboardTotals({ totals }: { totals: Totals }) {
  const { openDefects, coverage, passRate, activeCycles, projects } = totals;
  return (
    <section aria-label="Quality overview">
      <dl className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 lg:grid-cols-5">
        <StatTile label="Open critical defects" value={openDefects.critical.toLocaleString()} hint={`In ${projects} project(s)`} isAlert={openDefects.critical > 0} />
        <StatTile label="Open high defects" value={openDefects.high.toLocaleString()} hint={`In ${projects} project(s)`} />
        <StatTile
          label="Requirement coverage"
          value={formatPercent(coverage)}
          hint={coverage.total === 0 ? 'No requirements yet' : `${coverage.part} of ${coverage.total} requirements`}
        >
          <Meter percent={coverage.percent} />
        </StatTile>
        <StatTile
          label="Test pass rate"
          value={formatPercent(passRate)}
          hint={passRate.total === 0 ? 'No recorded test results yet' : `${passRate.part} of ${passRate.total} test cases, latest result`}
        >
          <Meter percent={passRate.percent} />
        </StatTile>
        <StatTile label="Active test cycles" value={activeCycles.toLocaleString()} hint="Currently in progress" />
      </dl>
    </section>
  );
}
