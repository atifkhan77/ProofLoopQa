import type { AutomationProgress } from '@/lib/api/reports';
import { useReport } from './report-context';
import { formatRate } from './report-format';
import ReportTable from './ReportTable';
import SectionCard from './SectionCard';

const cellsOf = ({ automated, inProgress, manual, total, rate }: AutomationProgress) => [automated, inProgress, manual, total, formatRate(rate)];

export default function AutomationSection() {
  const { automation } = useReport().report;
  const rows = automation.modules.map((module) => ({ key: module.id, cells: [module.name, ...cellsOf(module)] }));
  return (
    <SectionCard
      section="automation"
      title="Automation Progress"
      description="Test cases marked as automated, per module. A test cycle filter does not change these figures."
    >
      <ReportTable
        caption="Automation per module"
        head={['Module', 'Automated', 'In progress', 'Manual', 'Test cases', 'Rate']}
        rows={automation.total === 0 ? [] : [...rows, { key: 'total', cells: ['All test cases', ...cellsOf(automation)] }]}
        empty="There are no test cases."
      />
    </SectionCard>
  );
}
