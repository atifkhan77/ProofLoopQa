import type { DefectSeverity, DefectStatus, DefectUser } from '@/lib/api/defects';

export const SEVERITY_STYLES: Record<DefectSeverity, string> = {
  CRITICAL: 'bg-red-500/10 text-red-500 border-red-500/20',
  HIGH: 'bg-orange-500/10 text-orange-500 border-orange-500/20',
  MEDIUM: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20',
  LOW: 'bg-sidebar-accent text-sidebar-foreground border-border',
};

export const STATUS_STYLES: Record<DefectStatus, string> = {
  OPEN: 'bg-red-500/10 text-red-500 border-red-500/20',
  IN_PROGRESS: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
  IN_REVIEW: 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20',
  CLOSED: 'bg-green-500/10 text-green-500 border-green-500/20',
};

export const SEVERITY_LABELS: Record<DefectSeverity, string> = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };

export const STATUS_LABELS: Record<DefectStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  CLOSED: 'Closed',
};

export const PILL = 'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold';

export const FIELD =
  'block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

export const fullName = (user: DefectUser) => `${user.firstName} ${user.lastName}`;
export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
