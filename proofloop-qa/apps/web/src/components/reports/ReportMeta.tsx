import type { ProjectReportsData } from '@/lib/api/reports';
import { formatInstant, formatRange } from './report-dates';

/** What the figures cover and when they were read; also the heading of the printed report. */
export default function ReportMeta({ report: { project, period, filters, generatedAt } }: { report: ProjectReportsData }) {
  const scope = [filters.module && `module ${filters.module.name}`, filters.testCycle && `test cycle ${filters.testCycle.name}`].filter(Boolean);
  return (
    <p className="text-sm text-sidebar-foreground" data-testid="report-meta">
      <span className="font-medium text-foreground">{project.name}</span>
      {scope.length > 0 && `, ${scope.join(', ')}`}. Data from {formatRange(period.from, period.to)} ({period.days} {period.days === 1 ? 'day' : 'days'},{' '}
      {period.timeZone}). Generated {formatInstant(generatedAt, period.timeZone)}.
    </p>
  );
}
