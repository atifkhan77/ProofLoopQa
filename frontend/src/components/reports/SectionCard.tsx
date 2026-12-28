import { useState, type ReactNode } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { downloadBlob } from '@/components/test-cases/download';
import { Button } from '@/components/ui/button';
import { exportReportSection, type ReportSection } from '@/lib/api/reports';
import { getApiErrorMessage } from '@/lib/api-error';
import { useReport } from './report-context';

function ExportButton({ section, title }: { section: ReportSection; title: string }) {
  const { report, query } = useReport();
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportCsv = async () => {
    setIsExporting(true);
    setError(null);
    try {
      const { from, to } = report.period;
      // The dates of the report on screen: "today" may have changed since it was loaded.
      const blob = await exportReportSection(report.project.id, section, { ...query, from, to });
      downloadBlob(blob, `report-${section}-${from}-${to}.csv`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'The export failed. Try again.'));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="report-screen-only flex flex-col items-end gap-1">
      <Button variant="outline" size="sm" onClick={exportCsv} disabled={isExporting} aria-label={`Export CSV: ${title}`}>
        {isExporting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} Export CSV
      </Button>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

interface SectionCardProps {
  title: string;
  description: string;
  section: ReportSection;
  children: ReactNode;
}

export default function SectionCard({ title, description, section, children }: SectionCardProps) {
  return (
    <section aria-label={title} className="space-y-5 rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="max-w-3xl">
          <h2 className="text-lg font-bold text-foreground">{title}</h2>
          <p className="mt-1 text-sm text-sidebar-foreground">{description}</p>
        </div>
        <ExportButton section={section} title={title} />
      </div>
      {children}
    </section>
  );
}
