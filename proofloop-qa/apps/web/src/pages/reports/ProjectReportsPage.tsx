import { useCallback, useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';
import AutomationSection from '@/components/reports/AutomationSection';
import CoverageSection from '@/components/reports/CoverageSection';
import DefectSection from '@/components/reports/DefectSection';
import ExecutionSection from '@/components/reports/ExecutionSection';
import KpiRow from '@/components/reports/KpiRow';
import { ReportContext } from '@/components/reports/report-context';
import ReportFilters from '@/components/reports/ReportFilters';
import ReportMeta from '@/components/reports/ReportMeta';
import RiskSection from '@/components/reports/RiskSection';
import SummarySection from '@/components/reports/SummarySection';
import { usePrintDefinitions } from '@/components/reports/use-print-definitions';
import { useReportParams } from '@/components/reports/use-report-params';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProjectReports } from '@/lib/api/reports';
import '@/components/reports/reports.css';

export default function ProjectReportsPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { query, update, clear } = useReportParams();
  const load = useCallback(() => getProjectReports(projectId, query), [projectId, query]);
  const { data: report, error, isLoading } = useLoad(load);
  const context = useMemo(() => report && { report, query }, [report, query]);
  usePrintDefinitions();

  return (
    <div className="report-page space-y-6">
      <Link to={`/projects/${projectId}`} className="report-screen-only inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {report?.project.name ?? 'Project'}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Quality Reports & Analytics</h1>
          {report && <ReportMeta report={report} />}
        </div>
        <Button variant="outline" className="report-screen-only" onClick={() => window.print()} disabled={!report || isLoading}>
          <Printer aria-hidden="true" /> Print or save as PDF
        </Button>
      </header>

      <ReportFilters query={query} options={report?.filterOptions} onChange={update} />

      {error !== null && (
        <div className="space-y-3">
          <ErrorAlert message={getApiErrorMessage(error, 'Failed to load project reports')} />
          <Button variant="outline" onClick={clear}>Clear filters</Button>
        </div>
      )}
      {isLoading && !report && (
        <div className="flex h-64 items-center justify-center" role="status" aria-label="Loading reports">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      )}
      {context && (
        <ReportContext value={context}>
          <div className={`space-y-6 transition-opacity ${isLoading ? 'opacity-60' : ''}`} aria-busy={isLoading}>
            <KpiRow />
            <SummarySection />
            <ExecutionSection />
            <CoverageSection />
            <DefectSection />
            <AutomationSection />
            <RiskSection />
          </div>
        </ReportContext>
      )}
    </div>
  );
}
