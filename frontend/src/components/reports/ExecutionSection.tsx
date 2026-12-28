import { lazy } from 'react';
import { EXECUTION_SOURCES, type ExecutionSource, type MetricKey, type SourceTotals } from '@/lib/api/reports';
import ChartFrame from './ChartFrame';
import SourceMarker from './charts/SourceMarker';
import DefinitionList from './DefinitionList';
import { useReport } from './report-context';
import { formatRange } from './report-dates';
import { formatRate, hasResults, SOURCE_LABELS } from './report-format';
import ReportTable from './ReportTable';
import SectionCard from './SectionCard';

const PassedShareChart = lazy(() => import('./charts/PassedShareChart'));

const DEFINITION_OF: Record<ExecutionSource, MetricKey> = {
  manual: 'manualResults',
  automation: 'automatedTests',
  apiCollection: 'apiCollection',
  apiAdhoc: 'apiAdhoc',
};

const counts = ({ passed, failed, blocked, skipped, total, passRate }: SourceTotals) => [passed, failed, blocked, skipped, total, formatRate(passRate)];
const COUNT_HEAD = ['Passed', 'Failed', 'Blocked', 'Skipped', 'Total', 'Share passed'];

function SourceTable() {
  const { sources } = useReport().report.execution;
  const available = EXECUTION_SOURCES.flatMap((source) => (sources[source] ? [{ source, totals: sources[source] }] : []));
  return (
    <div className="space-y-3">
      <ReportTable
        caption="Results per source"
        head={['Source', ...COUNT_HEAD]}
        rows={available.map(({ source, totals }) => ({ key: source, cells: [SOURCE_LABELS[source], ...counts(totals)] }))}
      />
      {sources.automation?.runs && (
        <p className="text-sm text-sidebar-foreground">
          Automation runs: {sources.automation.runs.passed} passed, {sources.automation.runs.failed} failed.
        </p>
      )}
      {available.length < EXECUTION_SOURCES.length && (
        <p className="text-sm text-sidebar-foreground">
          Automated tests and API requests belong to the whole project. They cannot be split by module or test cycle, so this filter leaves them out.
        </p>
      )}
      <DefinitionList metrics={available.map(({ source }) => DEFINITION_OF[source])} />
    </div>
  );
}

function Trend() {
  const { granularity, sources, buckets } = useReport().report.execution;
  const active = EXECUTION_SOURCES.filter((source) => (sources[source]?.total ?? 0) > 0);
  const rows = buckets.flatMap((bucket) =>
    active.flatMap((source) => {
      const totals = bucket.sources[source];
      if (!totals || totals.total === 0) return [];
      return [{ key: `${bucket.from}-${source}`, cells: [formatRange(bucket.from, bucket.to), SOURCE_LABELS[source], ...counts(totals)] }];
    }),
  );
  return (
    <ChartFrame
      title={`Share of passed results per ${granularity}`}
      subtitle={
        granularity === 'day'
          ? 'Each source on its own. Days without results are left empty.'
          : 'Each source on its own. Weeks start on Monday; the first and the last one can be shorter. Weeks without results are left empty.'
      }
      legend={active.map((source) => ({ label: SOURCE_LABELS[source], mark: <SourceMarker source={source} /> }))}
      height={280}
      table={<ReportTable caption={`Results per ${granularity} and source`} head={[granularity === 'day' ? 'Day' : 'Week', 'Source', ...COUNT_HEAD]} textColumns={2} rows={rows} />}
    >
      <PassedShareChart buckets={buckets} sources={active} />
    </ChartFrame>
  );
}

export default function ExecutionSection() {
  const { execution, period } = useReport().report;
  return (
    <SectionCard
      section="execution"
      title="Test Execution Pass Rates"
      description={`Every recorded result, from four sources that are never added up: a manual result, an automated test and an API request are not the same unit. Days are cut at midnight in ${period.timeZone}.`}
    >
      {hasResults(execution.sources) ? <Trend /> : <p className="text-sm text-sidebar-foreground">No results were recorded in this period.</p>}
      <SourceTable />
    </SectionCard>
  );
}
