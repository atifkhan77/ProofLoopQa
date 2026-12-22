import { PROFILES } from './rules';
import { collectFailures, toFailure, type RunFailure } from './run-failures';
import { maskSecrets } from './secrets';
import { cleanTerminalText, keepEnds } from './text';
import { CONFIDENCES, type Category, type Confidence, type Failure, type RootCauseAnalysis } from './types';

export const MAX_STORED_FAILURES = 10;
const MAX_DEFECT_CHARS = 20_000;

const CONFIDENCE_REASONS: Record<Failure['confidence'], string> = {
  HIGH: 'The error of the failure itself names this cause.',
  MEDIUM: 'The text fits this cause, but other causes can produce it as well or it was not reported by the failure itself.',
  LOW: 'Only a weak hint was found. Treat this as a starting point.',
};

const lower = (confidence: Confidence): Confidence => CONFIDENCES[Math.max(0, CONFIDENCES.indexOf(confidence) - 1)];
const strongest = (failures: readonly RunFailure[]): Confidence =>
  CONFIDENCES[Math.max(...failures.map((failure) => CONFIDENCES.indexOf(failure.confidence)))];

/** Most frequent first; UNKNOWN last, because it explains nothing. */
function countCategories(failures: readonly RunFailure[]): Array<{ category: Category; count: number }> {
  const counts = new Map<Category, number>();
  for (const { category } of failures) counts.set(category, (counts.get(category) ?? 0) + 1);
  return [...counts]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => Number(a.category === 'UNKNOWN') - Number(b.category === 'UNKNOWN') || b.count - a.count);
}

const toStored = ({ title, file, category, confidence, signature, evidence }: RunFailure): Failure => ({ title, file, category, confidence, signature, evidence });

function describe(category: Category, matching: readonly RunFailure[], total: number): string {
  const { summary } = PROFILES[category];
  const example = matching.find((failure) => failure.title)?.title;
  if (!example) return summary;
  if (total === 1) return `${summary} Failed test: "${example}".`;
  return `${summary} This applies to ${matching.length} of ${total} failures, for example "${example}".`;
}

function build(failures: readonly RunFailure[], missing: string[], now: Date): RootCauseAnalysis {
  const categories = countCategories(failures);
  const category = categories[0]?.category ?? 'UNKNOWN';
  const matching = failures.filter((failure) => failure.category === category);
  const isMinority = matching.length * 2 < failures.length;
  const base = category === 'UNKNOWN' ? 'LOW' : strongest(matching);
  const profile = PROFILES[category];
  const reason = category === 'UNKNOWN' ? 'No known failure pattern was found.' : CONFIDENCE_REASONS[base];
  return {
    hypothesis: describe(category, matching, failures.length),
    likelyCulprit: profile.culprit,
    severityAssessment: profile.severity,
    suggestedRemediation: profile.remediation,
    category,
    confidence: isMinority ? lower(base) : base,
    confidenceReason: isMinority ? `${reason} Lowered, because most failures of this run have other causes.` : reason,
    source: 'RULE_BASED',
    model: null,
    failures: [...matching, ...failures.filter((failure) => failure.category !== category)].slice(0, MAX_STORED_FAILURES).map(toStored),
    failureCount: failures.length,
    categories,
    missing,
    analysedAt: now.toISOString(),
  };
}

/** `failures` includes the cleaned messages, which are not part of the stored analysis. */
export interface AnalysisDraft {
  analysis: RootCauseAnalysis;
  failures: RunFailure[];
}

export function analyseRun(run: { results: unknown; logs: string | null }, now: Date = new Date()): AnalysisDraft {
  const { failures, missing } = collectFailures(run);
  return { analysis: build(failures, missing, now), failures };
}

export interface DefectText {
  title: string;
  description: string;
  stepsToReproduce: string | null;
  /** Notes of the linked manual test execution. */
  executionNotes: string | null;
}

export function analyseDefect(defect: DefectText, now: Date = new Date()): AnalysisDraft {
  const parts = [defect.title, defect.description, defect.stepsToReproduce, defect.executionNotes];
  const text = keepEnds(maskSecrets(cleanTerminalText(parts.filter(Boolean).join('\n'))), MAX_DEFECT_CHARS);
  const failure = toFailure(null, text, 'DEFECT');
  const isUnknown = failure.category === 'UNKNOWN';
  const missing = isUnknown ? ['The defect text contains no error message, status code or log excerpt that points to a cause.'] : [];
  return { analysis: build([failure], missing, now), failures: [failure] };
}
