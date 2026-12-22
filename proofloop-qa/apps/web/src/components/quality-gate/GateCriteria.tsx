import type { CriterionKey, QualityGateCriteriaItem, QualityGateEvaluation } from '@/lib/api/quality-gate';
import { CRITERION_LABEL, describePassRateSource } from './gate-format';

const ORDER: CriterionKey[] = ['passRate', 'requirementCoverage', 'fullCoverage', 'criticalRisks', 'criticalDefects', 'highDefects'];

function rule(key: CriterionKey, item: QualityGateCriteriaItem): string {
  if (item.maxAllowed !== undefined) return `Max allowed: ${item.maxAllowed}`;
  if (!item.required) return 'Informational, not blocking';
  if (item.minimum !== undefined) return `Minimum: ${item.minimum}%`;
  return key === 'criticalRisks' ? 'Each needs a decision or a passing test case' : 'Strict 100% required';
}

function state(item: QualityGateCriteriaItem): { label: string; tone: string } {
  if (!item.required) return { label: 'Not enforced', tone: 'bg-sidebar-accent text-sidebar-foreground' };
  return item.passed
    ? { label: 'Passed', tone: 'bg-green-500/10 text-green-800 dark:text-green-400' }
    : { label: 'Failed', tone: 'bg-red-500/10 text-red-700 dark:text-red-400' };
}

function CriterionCard({ id, item }: { id: CriterionKey; item: QualityGateCriteriaItem }) {
  const { label, tone } = state(item);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-sidebar p-5 shadow-sm" aria-label={CRITERION_LABEL[id]}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-sidebar-foreground">{CRITERION_LABEL[id]}</h3>
      <div className="flex-1">
        <p className="text-xl font-bold text-foreground">{typeof item.current === 'number' ? `${item.current} Active` : item.current}</p>
        <p className="mt-1 text-xs text-sidebar-foreground">{rule(id, item)}</p>
      </div>
      <p className="border-t border-border pt-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
      </p>
    </li>
  );
}

export default function GateCriteria({ evaluation }: { evaluation: QualityGateEvaluation }) {
  return (
    <section aria-labelledby="gate-criteria-title">
      <h2 id="gate-criteria-title" className="mb-4 text-lg font-bold text-foreground">
        Gate Criteria Breakdown
      </h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ORDER.map((key) => (
          <CriterionCard key={key} id={key} item={evaluation.criteria[key]} />
        ))}
      </ul>
      <p className="mt-3 break-words text-xs text-sidebar-foreground">
        <span className="font-semibold">Pass rate source:</span> {describePassRateSource(evaluation.metrics)}
      </p>
    </section>
  );
}
