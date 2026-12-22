import type { Confidence, EvidenceSource, FailureCategory, FailureCluster, RootCauseAnalysis } from '@/lib/api/root-cause';

export const CATEGORY_LABELS: Record<FailureCategory, string> = {
  ASSERTION_MISMATCH: 'Assertion mismatch',
  LOCATOR_NOT_FOUND: 'Element not found',
  STRICT_MODE_VIOLATION: 'Ambiguous locator',
  TIMEOUT: 'Timeout',
  NETWORK: 'Navigation or network',
  DNS_TLS: 'DNS or TLS',
  HTTP_CLIENT_ERROR: 'HTTP 4xx',
  HTTP_SERVER_ERROR: 'HTTP 5xx',
  AUTHENTICATION: 'Authentication or authorization',
  SCRIPT_ERROR: 'Test script error',
  DEPENDENCY: 'Dependency or installation',
  BROWSER_CRASH: 'Browser crash',
  OUT_OF_MEMORY: 'Out of memory',
  INFRASTRUCTURE: 'Infrastructure or run setup',
  UNKNOWN: 'Unknown',
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = { HIGH: 'High confidence', MEDIUM: 'Medium confidence', LOW: 'Low confidence' };

export const EVIDENCE_LABELS: Record<EvidenceSource, string> = {
  TEST_ERROR: 'Error of the test',
  RUNNER: 'Message of the runner',
  LOG: 'Console log',
  DEFECT: 'Text of the bug report',
};

export const BEHAVIOUR_LABELS: Record<NonNullable<FailureCluster['behaviour']>, string> = {
  CONSISTENT: 'Consistent',
  FLAKY: 'Flaky',
};

export const sourceLabel = ({ source, model }: Pick<RootCauseAnalysis, 'source' | 'model'>): string =>
  source === 'AI' ? `AI (${model ?? 'unknown model'})` : 'Rule-based';

export const PILL = 'inline-flex w-fit items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold';
export const NEUTRAL = 'border-border bg-sidebar-accent text-foreground';
export const CONFIDENCE_STYLES: Record<Confidence, string> = {
  HIGH: 'border-green-500/40 bg-green-500/10 text-foreground',
  MEDIUM: 'border-yellow-500/40 bg-yellow-500/10 text-foreground',
  LOW: NEUTRAL,
};

export const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function formatDuration(ms: number | null): string {
  if (ms === null) return 'unknown';
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
