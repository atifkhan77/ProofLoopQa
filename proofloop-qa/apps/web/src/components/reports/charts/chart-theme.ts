import type { ExecutionSource } from '@/lib/api/reports';

export const AXIS = { stroke: 'var(--border)', tick: { fill: 'var(--sidebar-foreground)', fontSize: 12 }, tickLine: false } as const;

export const TOOLTIP = {
  contentStyle: { backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--popover-foreground)', fontWeight: 600 },
  itemStyle: { color: 'var(--popover-foreground)' },
} as const;

export const SOURCE_COLORS: Record<ExecutionSource, string> = {
  manual: 'var(--viz-manual)',
  automation: 'var(--viz-automation)',
  apiCollection: 'var(--viz-api-collection)',
  apiAdhoc: 'var(--viz-api-adhoc)',
};

/** Severity is ordered, so it uses steps of one hue: the strongest contrast is the most severe. */
export const SEVERITY_SERIES = [
  { key: 'criticalBugs', label: 'Critical', color: 'var(--viz-critical)' },
  { key: 'highBugs', label: 'High', color: 'var(--viz-high)' },
  { key: 'mediumBugs', label: 'Medium', color: 'var(--viz-medium)' },
  { key: 'lowBugs', label: 'Low', color: 'var(--viz-low)' },
] as const;
