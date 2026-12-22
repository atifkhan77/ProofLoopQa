import type { MetricKey } from '@/lib/api/reports';
import Definition from './Definition';
import Meter from './Meter';
import { useReport } from './report-context';
import { formatRate } from './report-format';

interface StatTileProps {
  label: string;
  value: string;
  note: string;
  definition: MetricKey;
  /** Shown as a bar; leave out for plain numbers. */
  rate?: number | null;
}

function StatTile({ label, value, note, definition, rate = null }: StatTileProps) {
  return (
    <div role="group" aria-label={label} className="report-keep flex flex-col gap-3 rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <h2 className="text-sm font-medium text-sidebar-foreground">{label}</h2>
      <p className="text-3xl font-semibold text-foreground">{value}</p>
      <Meter rate={rate} />
      <p className="text-xs text-sidebar-foreground">{note}</p>
      <Definition metric={definition} />
    </div>
  );
}

export default function KpiRow() {
  const { summary } = useReport().report;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-2">
      <StatTile
        label="Overall Pass Rate"
        value={formatRate(summary.overallPassRate)}
        rate={summary.overallPassRate}
        note={
          summary.totalExecuted === 0
            ? 'No manual results in this period'
            : `${summary.totalPassed} of ${summary.totalExecuted} test cases passed, by their latest result in this period`
        }
        definition="passRate"
      />
      <StatTile
        label="Requirement Coverage"
        value={formatRate(summary.requirementCoverageRate)}
        rate={summary.requirementCoverageRate}
        note={
          summary.totalRequirements === 0
            ? 'There are no requirements'
            : `${summary.coveredRequirements} of ${summary.totalRequirements}; ${summary.uncoveredNoTestCases} without tests, ${summary.blockedByCriticalBugs} blocked by a critical defect`
        }
        definition="coverage"
      />
      <StatTile
        label="Active Defects"
        value={String(summary.activeDefects)}
        note={`${summary.criticalDefects} critical; ${summary.totalDefects} reported in total`}
        definition="activeDefects"
      />
      <StatTile
        label="Automation Rate"
        value={formatRate(summary.automationRate)}
        rate={summary.automationRate}
        note={summary.totalTestCases === 0 ? 'There are no test cases' : `${summary.automatedTestCases} of ${summary.totalTestCases} test cases`}
        definition="automationRate"
      />
    </div>
  );
}
