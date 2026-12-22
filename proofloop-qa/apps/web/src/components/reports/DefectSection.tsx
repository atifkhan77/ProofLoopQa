import { lazy } from 'react';
import type { SeverityCounts } from '@/lib/api/reports';
import ChartFrame from './ChartFrame';
import { SEVERITY_SERIES } from './charts/chart-theme';
import DefinitionList from './DefinitionList';
import { useReport } from './report-context';
import { NO_DATA } from './report-format';
import ReportTable from './ReportTable';
import SectionCard from './SectionCard';

const SeverityChart = lazy(() => import('./charts/SeverityChart'));

const MAX_BARS = 12;
const ROW_HEIGHT = 36;
const AXIS_HEIGHT = 32;
const SEVERITY_HEAD = SEVERITY_SERIES.map(({ label }) => label);
const LEGEND = SEVERITY_SERIES.map(({ label, color }) => ({ label, mark: <rect x="-5" y="-5" width="10" height="10" rx="2" fill={color} /> }));

const severities = (row: SeverityCounts) => SEVERITY_SERIES.map(({ key }) => row[key]);

function DensityChart() {
  const { modules } = useReport().report.defectDensity;
  const affected = modules.filter((module) => module.activeBugs > 0).sort((a, b) => b.activeBugs - a.activeBugs);
  const bars = affected.slice(0, MAX_BARS).map((module) => ({ ...module, label: module.name }));
  const hidden = affected.length - bars.length;
  return (
    <ChartFrame
      title="Open defects per module"
      subtitle={`Number of defects that are not closed, by severity.${hidden > 0 ? ` The ${MAX_BARS} modules with the most defects; ${hidden} more are in the table.` : ''}`}
      legend={LEGEND}
      height={bars.length * ROW_HEIGHT + AXIS_HEIGHT}
      table={
        <ReportTable
          caption="Open defects and density per module"
          head={['Module', ...SEVERITY_HEAD, 'Total', 'Requirements', 'Defects per requirement']}
          rows={modules.map((module) => ({
            key: module.id,
            cells: [module.name, ...severities(module), module.activeBugs, module.requirementCount, module.density ?? NO_DATA],
          }))}
        />
      }
    >
      <SeverityChart rows={bars} />
    </ChartFrame>
  );
}

function AgeChart() {
  const { ageing } = useReport().report.defectDensity;
  const rows = ageing.map((row) => ({ ...row, label: `${row.bucket} days` }));
  return (
    <ChartFrame
      title="Age of open defects"
      subtitle="Days since the defect was reported, by severity."
      legend={LEGEND}
      height={rows.length * ROW_HEIGHT + AXIS_HEIGHT}
      table={
        <ReportTable
          caption="Age of open defects"
          head={['Age', ...SEVERITY_HEAD, 'Total']}
          rows={rows.map((row) => ({ key: row.bucket, cells: [row.label, ...severities(row), row.activeBugs] }))}
        />
      }
    >
      <SeverityChart rows={rows} />
    </ChartFrame>
  );
}

export default function DefectSection() {
  const { totalActiveBugs, opened, closed, closedWithoutDate } = useReport().report.defectDensity;
  return (
    <SectionCard
      section="defects"
      title="Defect Density by Module"
      description={`${opened} opened and ${closed} closed in this period; ${totalActiveBugs} not closed now. A test cycle filter does not change these figures.`}
    >
      {totalActiveBugs === 0 ? (
        <p className="text-sm text-sidebar-foreground">There are no open defects.</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 print:grid-cols-1">
          <DensityChart />
          <AgeChart />
        </div>
      )}
      {closedWithoutDate > 0 && (
        <p className="text-sm text-sidebar-foreground">Closed without a recorded date, and therefore in no period: {closedWithoutDate}.</p>
      )}
      <DefinitionList metrics={['density', 'ageing']} />
    </SectionCard>
  );
}
