import { useCallback, type ReactNode } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { getRiskExposure, getRiskSummary, type AttentionList, type RiskSummary } from '@/lib/api/risks';
import { getApiErrorMessage } from '@/lib/api-error';
import ErrorAlert from './ErrorAlert';
import ExposureTable from './ExposureTable';
import LevelBadge from './LevelBadge';
import RiskHeatMap from './RiskHeatMap';
import { useLoad } from './use-load';

interface RiskAnalysisProps {
  projectId: string;
  version: number;
  onSelectCell: (probability: number, impact: number) => void;
  onSelectRequirement: (requirementId: string) => void;
  onOpen: (riskId: string) => void;
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-3">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {note && <p className="text-sm text-sidebar-foreground">{note}</p>}
      {children}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="rounded-xl border border-border bg-sidebar p-4">
      <dt className="text-sm text-sidebar-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-foreground">{value}</dd>
      <dd className="text-xs text-sidebar-foreground">{note}</dd>
    </div>
  );
}

function Totals({ summary }: { summary: RiskSummary }) {
  const { inherentTotal, residualTotal, activeRisks, totalRisks, byStatus, byLevel } = summary;
  const reduction = Math.round(((inherentTotal - residualTotal) / inherentTotal) * 100);
  return (
    <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tile label="Risks not closed" value={activeRisks} note={`${totalRisks} logged, ${byStatus.CLOSED} closed`} />
      <Tile label="Critical or high" value={byLevel.CRITICAL + byLevel.HIGH} note="By inherent score, not closed" />
      <Tile label="Inherent total" value={inherentTotal} note="Sum of probability × impact" />
      <Tile label="Residual total" value={residualTotal} note={`${reduction}% lower than inherent`} />
    </dl>
  );
}

function Attention({ list, empty, onOpen }: { list: AttentionList; empty: string; onOpen: (riskId: string) => void }) {
  if (list.total === 0) return <p className="text-sm text-sidebar-foreground">{empty}</p>;
  return (
    <>
      <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-sidebar">
        {list.items.map((risk) => (
          <li key={risk.id} className="flex items-start justify-between gap-3 p-3">
            <div className="min-w-0">
              <button type="button" onClick={() => onOpen(risk.id)} className="text-left text-sm font-medium text-foreground underline-offset-4 hover:underline">
                {risk.title}
              </button>
              <p className="text-xs text-sidebar-foreground">
                {risk.requirement.reqId}: {risk.requirement.title}
              </p>
              {risk.failedTestCases.length > 0 && (
                <p className="text-xs text-sidebar-foreground">Failed: {risk.failedTestCases.map((testCase) => testCase.tcId).join(', ')}</p>
              )}
            </div>
            <LevelBadge level={risk.currentLevel} />
          </li>
        ))}
      </ul>
      {list.total > list.items.length && (
        <p className="text-xs text-sidebar-foreground">
          Showing the {list.items.length} highest of {list.total}.
        </p>
      )}
    </>
  );
}

export default function RiskAnalysis({ projectId, version, onSelectCell, onSelectRequirement, onOpen }: RiskAnalysisProps) {
  const load = useCallback(() => Promise.all([getRiskSummary(projectId), getRiskExposure(projectId)]), [projectId]);
  const { data, error } = useLoad(load, version);

  if (error) return <ErrorAlert message={getApiErrorMessage(error, 'Failed to load the risk analysis')} />;
  if (!data) {
    return (
      <div role="status" aria-label="Loading risk analysis" className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const [summary, exposure] = data;
  if (summary.activeRisks === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 px-4 text-center">
        <ShieldAlert className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
        <h2 className="text-lg font-medium text-foreground">Nothing to analyse</h2>
        <p className="mt-1 text-sm text-sidebar-foreground">
          {summary.totalRisks === 0 ? 'This project has no risks yet.' : 'Every risk in this project is closed.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Totals summary={summary} />
      <Section title="Heat map">
        <RiskHeatMap cells={summary.heatMap} onSelect={onSelectCell} />
      </Section>
      <Section
        title="Where to test first"
        note="Exposure adds up score² ÷ 25 for each risk that is not closed, using the residual score after mitigation. One 5 × 5 risk counts 25; a risk scored 5 counts 1."
      >
        <ExposureTable rows={exposure} onSelect={onSelectRequirement} />
      </Section>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Section title={`Risks without a test case (${summary.withoutTestCase.total})`} note="Their requirement has no linked test case.">
          <Attention list={summary.withoutTestCase} empty="Every risk's requirement has at least one test case." onOpen={onOpen} />
        </Section>
        <Section title={`Risks with failing tests (${summary.withFailingTests.total})`} note="The latest pass or fail result of a linked test case is a failure.">
          <Attention list={summary.withFailingTests} empty="No linked test case failed in its latest run." onOpen={onOpen} />
        </Section>
      </div>
    </div>
  );
}
