import DefinitionList from './DefinitionList';
import { useReport } from './report-context';
import { formatRange } from './report-dates';
import { formatChange, formatMetric } from './report-format';
import ReportTable from './ReportTable';
import SectionCard from './SectionCard';

export default function SummarySection() {
  const { comparison, period } = useReport().report;
  return (
    <SectionCard
      section="summary"
      title="Executive Summary"
      description={`Change against the previous ${period.days} days (${formatRange(period.previousFrom, period.previousTo)}). Coverage, open defects and automation show the current state and have no earlier value to compare with.`}
    >
      <ReportTable
        caption="Change against the previous period"
        head={['Metric', 'This period', 'Previous period', 'Change']}
        rows={comparison.map((metric) => ({
          key: metric.key,
          cells: [metric.name, formatMetric(metric.current, metric.unit), formatMetric(metric.previous, metric.unit), formatChange(metric)],
        }))}
      />
      <p className="text-xs text-sidebar-foreground">
        A manual result that is recorded again counts only in the period of its latest recording, so an earlier period can lose results over time.
      </p>
      <DefinitionList metrics={['manualResults', 'automatedTests', 'defectsOpened', 'defectsClosed']} />
    </SectionCard>
  );
}
