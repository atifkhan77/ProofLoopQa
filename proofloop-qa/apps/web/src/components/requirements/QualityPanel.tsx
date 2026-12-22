import type { RequirementQuality } from '@/lib/api/requirements';
import { Pill } from './Pill';
import { SEVERITY_BADGE, scoreColor } from './styles';

/** Findings of the rule-based analyser. Null while loading or when the analysis failed. */
export default function QualityPanel({ quality, error }: { quality: RequirementQuality | null; error: string | null }) {
  return (
    <section aria-labelledby="quality-heading" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="quality-heading" className="text-sm font-semibold text-foreground">Quality Analysis</h3>
        {quality && (
          <p className="text-sm text-sidebar-foreground">
            Score <span className={`text-lg font-bold ${scoreColor(quality.score)}`}>{quality.score}</span>/100
          </p>
        )}
      </div>
      <p className="text-xs text-sidebar-foreground">Rule-based check of the English text. No AI is involved; the same text always gives the same score.</p>
      {error && <p className="text-sm text-red-500">{error}</p>}
      {!quality && !error && <p className="text-sm text-sidebar-foreground">Analysing...</p>}
      {quality?.findings.length === 0 && <p className="text-sm text-green-500">No rule was triggered.</p>}
      {quality && quality.findings.length > 0 && (
        <>
          <ul aria-label="Quality findings" className="space-y-2">
            {quality.findings.map((finding, index) => (
              <li key={`${finding.ruleId}-${index}`} className="space-y-1 rounded-md border border-border bg-background p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={SEVERITY_BADGE[finding.severity]}>{finding.severity}</Pill>
                  <span className="font-medium text-foreground">{finding.ruleName}</span>
                </div>
                <p className="text-foreground">{finding.message}</p>
                {finding.excerpt && (
                  <blockquote className="border-l-2 border-border pl-2 text-xs text-sidebar-foreground [overflow-wrap:anywhere]">{finding.excerpt}</blockquote>
                )}
                <p className="text-xs text-sidebar-foreground">{finding.suggestion}</p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-sidebar-foreground">
            100 {quality.deductions.map((item) => `- ${item.points} (${item.ruleName.toLowerCase()})`).join(' ')} = {quality.score}
          </p>
        </>
      )}
    </section>
  );
}
