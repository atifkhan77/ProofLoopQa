import type { ProjectQuality } from '@/lib/api/requirements';
import { Pill } from './Pill';
import { SEVERITY_BADGE, scoreColor } from './styles';

/** Average score, most frequent findings and the documented weights of the rule-based analyser. */
export default function QualityOverview({ quality }: { quality: ProjectQuality }) {
  return (
    <section aria-labelledby="quality-overview-heading" className="space-y-4 rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="quality-overview-heading" className="text-base font-bold text-foreground">Requirement Quality</h2>
          <p className="mt-1 text-xs text-sidebar-foreground">Rule-based check of titles, descriptions and acceptance criteria (English word lists, no AI).</p>
        </div>
        <p className="text-sm text-sidebar-foreground">
          {quality.averageScore === null ? (
            'Nothing to analyse yet'
          ) : (
            <>
              Average score <span className={`text-2xl font-bold ${scoreColor(quality.averageScore)}`}>{quality.averageScore}</span>/100
            </>
          )}
        </p>
      </div>
      {quality.byRule.length > 0 && (
        <ul aria-label="Most frequent findings" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground">
          {quality.byRule.map((rule) => (
            <li key={rule.ruleId} className="flex items-center gap-2">
              <Pill tone={SEVERITY_BADGE[rule.severity]}>{rule.severity}</Pill>
              {rule.ruleName}: {rule.requirements} of {quality.analysedCount}
            </li>
          ))}
        </ul>
      )}
      <details className="text-sm text-sidebar-foreground">
        <summary className="cursor-pointer font-medium text-foreground">How the score is calculated</summary>
        <p className="mt-2 text-xs">Every requirement starts at 100. Each finding deducts points, up to a limit per rule; the score never goes below 0.</p>
        <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
          {quality.rules.map((rule) => (
            <li key={rule.id}>{rule.name}: {rule.weight} per finding, at most {rule.maxDeduction}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
