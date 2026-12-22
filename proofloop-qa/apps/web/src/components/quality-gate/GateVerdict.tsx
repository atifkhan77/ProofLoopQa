import { AlertTriangle, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import type { QualityGateEvaluation } from '@/lib/api/quality-gate';
import { formatRate, formatStatus, STATUS_TONE } from './gate-format';

function Rate({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="md:text-right">
      <dt className="text-xs font-semibold uppercase tracking-wider text-sidebar-foreground">{label}</dt>
      <dd className="mt-0.5 text-2xl font-bold text-foreground">{formatRate(value)}</dd>
    </div>
  );
}

function summary({ isReleaseReady, hasEvidence, blockingReasons }: QualityGateEvaluation): string {
  if (!isReleaseReady) return `${blockingReasons.length} blocking criterion(s) must be resolved before release.`;
  return hasEvidence
    ? 'No enforced criterion is violated.'
    : 'No enforced criterion is violated, but nothing has been tested. This is not proof of quality.';
}

export default function GateVerdict({ evaluation }: { evaluation: QualityGateEvaluation }) {
  const { status, isReleaseReady, hasEvidence, blockingReasons, warnings, metrics } = evaluation;
  const Icon = isReleaseReady ? CheckCircle2 : XCircle;
  const tone = isReleaseReady && !hasEvidence ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-400' : STATUS_TONE[status];

  return (
    <div className="space-y-4">
      <section aria-label="Verdict" className={`flex flex-col gap-6 rounded-2xl border p-5 shadow-sm sm:p-8 md:flex-row md:items-center md:justify-between ${tone}`}>
        <div className="flex items-center gap-4">
          <Icon className="h-10 w-10 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              {isReleaseReady ? 'RELEASE READY: ' : 'RELEASE BLOCKED: '}
              {formatStatus(status)}
            </p>
            <p className="mt-1 text-sm text-foreground">{summary(evaluation)}</p>
          </div>
        </div>
        <dl className="flex gap-8">
          <Rate label="Pass Rate" value={metrics.overallPassRate} />
          <Rate label="Requirement Coverage" value={metrics.requirementCoverageRate} />
        </dl>
      </section>

      {blockingReasons.length > 0 && (
        <section aria-label="Blocking conditions" className="rounded-xl border border-red-500/30 bg-sidebar p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-red-700 dark:text-red-400">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" /> Blocking Conditions
          </h2>
          <MessageList items={blockingReasons} />
        </section>
      )}
      {warnings.length > 0 && (
        <section aria-label="Warnings" className="rounded-xl border border-amber-500/40 bg-sidebar p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" /> Warnings
          </h2>
          <MessageList items={warnings} />
        </section>
      )}
    </div>
  );
}

export function MessageList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 break-words pl-5 text-sm text-foreground">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
