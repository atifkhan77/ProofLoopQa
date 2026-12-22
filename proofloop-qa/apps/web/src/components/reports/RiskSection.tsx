import { Link } from 'react-router';
import type { RiskFigures, RiskLevelKey } from '@/lib/api/reports';
import DefinitionList from './DefinitionList';
import { useReport } from './report-context';
import ReportTable from './ReportTable';
import SectionCard from './SectionCard';

const TOP = 10;
const LEVEL_LABELS: Record<RiskLevelKey, string> = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const LEVELS = Object.keys(LEVEL_LABELS) as RiskLevelKey[];

function Figures({ risks }: { risks: RiskFigures }) {
  const figures = [
    { label: 'Risks not closed', value: risks.activeRisks },
    { label: 'Inherent score, total', value: risks.inherentTotal },
    { label: 'Current score, total', value: risks.currentTotal },
    { label: 'Without a test case', value: risks.withoutTestCase },
    { label: 'With a failing test', value: risks.withFailingTests },
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-5 print:grid-cols-5">
      {figures.map(({ label, value }) => (
        <div key={label} className="report-keep">
          <dt className="text-xs text-sidebar-foreground">{label}</dt>
          <dd className="text-xl font-semibold text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Exposure({ risks }: { risks: RiskFigures }) {
  const top = risks.requirements.slice(0, TOP);
  return (
    <>
      <Figures risks={risks} />
      <p className="text-sm text-foreground">
        By inherent level: {LEVELS.map((level) => `${risks.byLevel[level]} ${LEVEL_LABELS[level].toLowerCase()}`).join(', ')}.
      </p>
      <ReportTable
        caption="Requirements with the highest exposure"
        head={['Requirement', 'Module', 'Highest level', 'Risks', 'Test cases', 'Failing', 'Exposure']}
        textColumns={3}
        rows={top.map((row) => ({
          key: row.requirementId,
          cells: [`${row.reqId} ${row.title}`, row.module.name, LEVEL_LABELS[row.highestLevel], row.activeRisks, row.testCases, row.failingTestCases, row.exposure],
        }))}
      />
      {risks.requirements.length > top.length && (
        <p className="text-sm text-sidebar-foreground">The {TOP} highest of {risks.requirements.length}; the CSV holds all.</p>
      )}
    </>
  );
}

function Content({ risks }: { risks: RiskFigures | null }) {
  if (!risks) return <p className="text-sm text-foreground">The risk register is too large to be analysed in a report. The risk analysis page holds the figures.</p>;
  if (risks.activeRisks > 0) return <Exposure risks={risks} />;
  return <p className="text-sm text-sidebar-foreground">{risks.totalRisks === 0 ? 'No risks are registered.' : 'All registered risks are closed.'}</p>;
}

export default function RiskSection() {
  const { risks, project } = useReport().report;
  return (
    <SectionCard section="risks" title="Risk Exposure" description="Current state of the risk register. The period and a test cycle filter do not change these figures.">
      <Content risks={risks} />
      <Link to={`/projects/${project.id}/risks?view=analysis`} className="report-screen-only inline-block text-sm text-primary hover:underline">
        Open the risk analysis
      </Link>
      <DefinitionList metrics={['riskExposure', 'riskScore']} />
    </SectionCard>
  );
}
