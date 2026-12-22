import { formatDateTime } from '@/components/defects/defect-format';
import type { AnalysedFailure, RootCauseAnalysis } from '@/lib/api/root-cause';
import { CATEGORY_LABELS, CONFIDENCE_LABELS, CONFIDENCE_STYLES, count, EVIDENCE_LABELS, NEUTRAL, PILL, sourceLabel } from './labels';

const heading = 'text-xs font-semibold uppercase tracking-wider text-sidebar-foreground';

function Evidence({ failure }: { failure: AnalysedFailure }) {
  return (
    <li className="space-y-2 rounded-lg border border-border bg-background p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="min-w-0 break-words font-medium text-foreground">{failure.title ?? 'Whole target'}</span>
        <span className={`${PILL} ${NEUTRAL}`}>{CATEGORY_LABELS[failure.category]}</span>
      </div>
      {failure.file && <p className="break-all font-mono text-xs text-sidebar-foreground">{failure.file}</p>}
      {failure.evidence ? (
        <figure>
          <figcaption className="text-xs text-sidebar-foreground">{EVIDENCE_LABELS[failure.evidence.source]}</figcaption>
          <pre className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-sidebar-accent p-2 font-mono text-xs text-foreground">
            {failure.evidence.excerpt}
          </pre>
        </figure>
      ) : (
        <p className="text-xs text-sidebar-foreground">This failure has no error message.</p>
      )}
    </li>
  );
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <dt className={heading}>{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{children}</dd>
    </div>
  );
}

export default function AnalysisReport({ analysis }: { analysis: RootCauseAnalysis }) {
  const { failures, failureCount, categories, missing } = analysis;
  return (
    <div className="space-y-5">
      <section aria-labelledby="hypothesis-title" className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
        <h3 id="hypothesis-title" className={heading}>Root cause hypothesis</h3>
        <div className="flex flex-wrap gap-2">
          <span data-testid="analysis-category" className={`${PILL} ${NEUTRAL}`}>{CATEGORY_LABELS[analysis.category]}</span>
          <span data-testid="analysis-confidence" className={`${PILL} ${CONFIDENCE_STYLES[analysis.confidence]}`}>{CONFIDENCE_LABELS[analysis.confidence]}</span>
          <span data-testid="analysis-source" className={`${PILL} ${NEUTRAL}`}>{sourceLabel(analysis)}</span>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{analysis.hypothesis}</p>
        <p className="text-xs text-sidebar-foreground">
          {analysis.confidenceReason} Analysed {formatDateTime(analysis.analysedAt)}.
        </p>
      </section>

      {missing.length > 0 && (
        <section aria-labelledby="missing-title" className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-4">
          <h3 id="missing-title" className="text-sm font-semibold text-foreground">Missing information</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground">
            {missing.map((text) => <li key={text}>{text}</li>)}
          </ul>
        </section>
      )}

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Fact label="Likely culprit">{analysis.likelyCulprit}</Fact>
        <Fact label="Impact on testing">{analysis.severityAssessment}</Fact>
        <div className="sm:col-span-2">
          <Fact label="Next steps">{analysis.suggestedRemediation}</Fact>
        </div>
      </dl>

      {failures.length > 0 && (
        <section aria-labelledby="evidence-title">
          <h3 id="evidence-title" className={heading}>Evidence</h3>
          {categories.length > 1 && (
            <p className="mt-1 text-sm text-sidebar-foreground">
              {categories.map(({ category, count: n }) => `${CATEGORY_LABELS[category]}: ${n}`).join(' · ')}
            </p>
          )}
          <ul className="mt-2 space-y-3">
            {failures.map((failure, index) => <Evidence key={`${failure.signature}-${index}`} failure={failure} />)}
          </ul>
          {failureCount > failures.length && (
            <p className="mt-2 text-xs text-sidebar-foreground">Showing {failures.length} of {count(failureCount, 'failure')}.</p>
          )}
        </section>
      )}
    </div>
  );
}
