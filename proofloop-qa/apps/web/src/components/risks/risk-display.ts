import type { RiskLevel, RiskStatus } from '@/lib/api/risks';

export const LEVELS: readonly RiskLevel[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
export const STATUSES: readonly RiskStatus[] = ['OPEN', 'MITIGATED', 'ACCEPTED', 'CLOSED'];

/** `status` filter value for every risk the heat map counts. */
export const ACTIVE_STATUSES = 'OPEN,MITIGATED,ACCEPTED';

export const LEVEL_LABEL: Record<RiskLevel, string> = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
export const STATUS_LABEL: Record<RiskStatus, string> = {
  OPEN: 'Open',
  MITIGATED: 'Mitigated',
  ACCEPTED: 'Accepted',
  CLOSED: 'Closed',
};

export const LEVEL_BADGE: Record<RiskLevel, string> = {
  CRITICAL: 'text-red-700 dark:text-red-400 bg-red-500/10 border-red-500/30',
  HIGH: 'text-orange-700 dark:text-orange-400 bg-orange-500/10 border-orange-500/30',
  MEDIUM: 'text-yellow-800 dark:text-yellow-400 bg-yellow-500/10 border-yellow-500/30',
  LOW: 'text-green-800 dark:text-green-400 bg-green-500/10 border-green-500/30',
};

/** Mirrors RISK_TRANSITIONS in apps/api/src/services/risks/workflow.ts, which enforces it. */
export const NEXT_STATUSES: Record<RiskStatus, readonly RiskStatus[]> = {
  OPEN: ['MITIGATED', 'ACCEPTED', 'CLOSED'],
  MITIGATED: ['OPEN', 'ACCEPTED', 'CLOSED'],
  ACCEPTED: ['OPEN', 'MITIGATED', 'CLOSED'],
  CLOSED: ['OPEN'],
};

export const inputClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';
