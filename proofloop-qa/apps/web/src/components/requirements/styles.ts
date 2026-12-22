import type { FindingSeverity, RequirementPriority, RequirementStatus } from '@/lib/api/requirements';

export const inputClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

export const PRIORITY_BADGE: Record<RequirementPriority, string> = {
  HIGH: 'text-red-500 bg-red-500/10',
  MEDIUM: 'text-yellow-500 bg-yellow-500/10',
  LOW: 'text-green-500 bg-green-500/10',
};

export const SEVERITY_BADGE: Record<FindingSeverity, string> = {
  HIGH: 'text-red-500 bg-red-500/10',
  MEDIUM: 'text-yellow-500 bg-yellow-500/10',
  LOW: 'text-blue-500 bg-blue-500/10',
};

export const STATUS_BADGE: Record<RequirementStatus, string> = {
  DRAFT: 'text-sidebar-foreground bg-sidebar-accent',
  IN_REVIEW: 'text-blue-500 bg-blue-500/10',
  APPROVED: 'text-green-500 bg-green-500/10',
};

export const STATUS_LABEL: Record<RequirementStatus, string> = { DRAFT: 'Draft', IN_REVIEW: 'In review', APPROVED: 'Approved' };

export const scoreColor = (score: number) => (score >= 80 ? 'text-green-500' : score >= 50 ? 'text-yellow-500' : 'text-red-500');
