import { useCallback, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import RiskDialog from '@/components/risks/RiskDialog';
import { useLoad } from '@/components/risks/use-load';
import { getApiErrorMessage } from '@/lib/api-error';
import { getSavedEvaluation, type EvaluationComparison, type EvaluationDetail, type GateThresholds } from '@/lib/api/quality-gate';
import {
  CRITERION_LABEL,
  describePassRateSource,
  formatMetric,
  formatStatus,
  formatThreshold,
  METRIC_LABEL,
  STATUS_TONE,
  THRESHOLD_LABEL,
} from './gate-format';
import { MessageList } from './GateVerdict';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Comparison({ comparison, current }: { comparison: EvaluationComparison | null; current: EvaluationDetail }) {
  if (!comparison) return <p className="text-sm text-sidebar-foreground">This is the first saved evaluation of the project.</p>;
  const { previous, statusChanged, newlyFailing, resolved, metrics, config } = comparison;
  const names = (keys: typeof newlyFailing) => keys.map((key) => CRITERION_LABEL[key]).join(', ');
  return (
    <div className="space-y-2 text-sm text-foreground">
      <p className="break-words">
        Compared with {previous.releaseName ?? 'an unnamed evaluation'} ({new Date(previous.createdAt).toLocaleString()}):{' '}
        {statusChanged ? `${formatStatus(previous.status)} → ${formatStatus(current.status)}` : `verdict unchanged (${formatStatus(current.status)})`}
      </p>
      {newlyFailing.length > 0 && <p>Newly failing: {names(newlyFailing)}</p>}
      {resolved.length > 0 && <p>Resolved: {names(resolved)}</p>}
      <ul aria-label="Metric changes" className="text-sidebar-foreground">
        {metrics.map(({ metric, from, to }) => (
          <li key={metric}>
            {METRIC_LABEL[metric] ?? metric}: {from === to ? `${formatMetric(metric, to)} (unchanged)` : `${formatMetric(metric, from)} → ${formatMetric(metric, to)}`}
          </li>
        ))}
      </ul>
      {config.length > 0 && (
        <>
          <p>The thresholds were changed in between:</p>
          <ul aria-label="Threshold changes" className="text-sidebar-foreground">
            {config.map(({ field, from, to }) => (
              <li key={field}>
                {THRESHOLD_LABEL[field]}: {formatThreshold(from)} → {formatThreshold(to)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Detail({ evaluation }: { evaluation: EvaluationDetail }) {
  const { status, blockingReasons, warnings, metrics, config } = evaluation;
  return (
    <div className="space-y-5">
      <p>
        <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${STATUS_TONE[status]}`}>{formatStatus(status)}</span>
      </p>
      {blockingReasons.length > 0 && (
        <Section title="Blocking conditions">
          <MessageList items={blockingReasons} />
        </Section>
      )}
      {warnings.length > 0 && (
        <Section title="Warnings">
          <MessageList items={warnings} />
        </Section>
      )}
      <Section title="Change since the previous evaluation">
        <Comparison comparison={evaluation.comparison} current={evaluation} />
      </Section>
      <Section title="Pass rate source">
        <p className="break-words text-sm text-sidebar-foreground">{describePassRateSource(metrics)}</p>
      </Section>
      <Section title="Thresholds used">
        <ul className="text-sm text-sidebar-foreground">
          {(Object.keys(THRESHOLD_LABEL) as Array<keyof GateThresholds>).map((field) => (
            <li key={field}>
              {THRESHOLD_LABEL[field]}: {formatThreshold(config[field])}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

interface EvaluationDetailDialogProps {
  projectId: string;
  evaluationId: string;
  onClose: () => void;
}

export default function EvaluationDetailDialog({ projectId, evaluationId, onClose }: EvaluationDetailDialogProps) {
  const load = useCallback(() => getSavedEvaluation(projectId, evaluationId), [projectId, evaluationId]);
  const { data, error } = useLoad(load);
  return (
    <RiskDialog title={data ? (data.releaseName ?? 'Unnamed evaluation') : 'Saved evaluation'} onClose={onClose}>
      {error !== null && <ErrorAlert message={getApiErrorMessage(error, 'Failed to load the evaluation')} />}
      {!data && error === null && (
        <div role="status" aria-label="Loading evaluation" className="flex justify-center p-8">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {data && <Detail evaluation={data} />}
    </RiskDialog>
  );
}
