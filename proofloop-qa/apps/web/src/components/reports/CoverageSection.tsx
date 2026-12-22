import type { MetricKey, Share } from '@/lib/api/reports';
import Definition from './Definition';
import Meter from './Meter';
import { useReport } from './report-context';
import { formatRate } from './report-format';
import RequirementTable from './RequirementTable';
import SectionCard from './SectionCard';

function CoverageRow({ metric, share, total }: { metric: MetricKey; share: Share; total: number }) {
  const { name } = useReport().report.definitions[metric];
  return (
    <li className="report-keep space-y-2 rounded-lg border border-border p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-medium text-foreground">{name}</h3>
        <span className="text-xl font-semibold text-foreground">{formatRate(share.rate)}</span>
      </div>
      <Meter rate={share.rate} />
      <p className="text-xs text-sidebar-foreground">{share.count} of {total} requirements</p>
      <Definition metric={metric} />
    </li>
  );
}

export default function CoverageSection() {
  const { requirementCoverage: coverage } = useReport().report;
  const total = coverage.totalRequirements;
  return (
    <SectionCard
      section="coverage"
      title="Requirement Coverage Breakdown"
      description="Having a test case, having run it and having passed it are three different things. A test cycle filter limits the results that count here."
    >
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3 print:grid-cols-3">
        <CoverageRow metric="linked" share={coverage.withTestCase} total={total} />
        <CoverageRow metric="executed" share={coverage.executed} total={total} />
        <CoverageRow metric="passing" share={coverage.passing} total={total} />
      </ul>
      <RequirementTable requirements={coverage.requirements} total={total} isTruncated={coverage.isTruncated} />
    </SectionCard>
  );
}
