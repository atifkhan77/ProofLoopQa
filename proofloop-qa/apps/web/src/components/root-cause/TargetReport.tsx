import { useEffect, useState } from 'react';
import { Loader2, Microscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import type { AiStatus } from '@/lib/api/ai';
import { analyseRootCause, getRootCause, type RootCauseResponse, type TargetKind } from '@/lib/api/root-cause';
import AnalysisReport from './AnalysisReport';
import ComparisonPanel from './ComparisonPanel';
import ErrorNotice from './ErrorNotice';

export interface Target {
  kind: TargetKind;
  id: string;
  name: string;
  hasAnalysis: boolean;
}

interface TargetReportProps {
  target: Target;
  canAnalyse: boolean;
  ai: AiStatus | null;
  onAnalysed: () => void;
}

/** Mounted per target (key), so that a late answer can never show up under another one. */
export default function TargetReport({ target, canAnalyse, ai, onAnalysed }: TargetReportProps) {
  const { kind, id, name, hasAnalysis } = target;
  const [result, setResult] = useState<RootCauseResponse | null>(null);
  const [isBusy, setIsBusy] = useState(hasAnalysis);
  const [error, setError] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(false);
  const [loadsStored] = useState(hasAnalysis);

  useEffect(() => {
    if (!loadsStored) return;
    let isCurrent = true;
    getRootCause(kind, id)
      .then((stored) => isCurrent && setResult(stored))
      .catch((err: unknown) => isCurrent && setError(getApiErrorMessage(err, 'Failed to load the analysis')))
      .finally(() => isCurrent && setIsBusy(false));
    return () => {
      isCurrent = false;
    };
  }, [kind, id, loadsStored]);

  const analyse = async () => {
    setIsBusy(true);
    setError(null);
    try {
      setResult(await analyseRootCause(kind, id, useAi));
      onAnalysed();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to analyse the failure'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section aria-label="Analysis" className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <h2 className="min-w-0 break-words text-base font-semibold text-foreground">{name}</h2>
        {canAnalyse && (
          <div className="flex flex-wrap items-center gap-3">
            {ai?.configured && (
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={useAi} onChange={(event) => setUseAi(event.target.checked)} disabled={isBusy} />
                Refine with AI
              </label>
            )}
            <Button size="sm" onClick={() => void analyse()} disabled={isBusy}>
              {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Microscope aria-hidden="true" />}
              {result ? 'Analyse again' : 'Analyse'}
            </Button>
          </div>
        )}
      </header>
      {useAi && ai?.configured && (
        <p className="text-xs text-sidebar-foreground">Shortened error text is sent to {ai.model}. Recognised credentials and email addresses are masked first.</p>
      )}
      {error && <ErrorNotice message={error} />}
      {result?.warning && <p role="status" className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-foreground">{result.warning}</p>}
      <ReportBody result={result} isBusy={isBusy} canAnalyse={canAnalyse} />
      {kind === 'run' && <ComparisonPanel executionId={id} />}
    </section>
  );
}

function ReportBody({ result, isBusy, canAnalyse }: { result: RootCauseResponse | null; isBusy: boolean; canAnalyse: boolean }) {
  if (result?.analysis) return <AnalysisReport analysis={result.analysis} />;
  if (result) {
    return (
      <div className="space-y-2 rounded-lg border border-border bg-background p-4 text-sm">
        <p className="whitespace-pre-wrap break-words text-foreground">{result.hypothesis}</p>
        <p className="text-sidebar-foreground">This older result was stored without evidence. {canAnalyse && 'Analyse again to replace it.'}</p>
      </div>
    );
  }
  if (isBusy) {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-sidebar-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </div>
    );
  }
  return <p className="text-sm text-sidebar-foreground">Not analysed yet. {!canAnalyse && 'Your role can read analyses but not create them.'}</p>;
}
