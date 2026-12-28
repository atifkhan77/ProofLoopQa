import type { CycleStatus, ExecutionStatus, TestCycleStats } from '@/lib/api/test-cycles';
import { AlertTriangle, CheckCircle2, Clock, PauseCircle, XCircle, type LucideIcon } from 'lucide-react';

export const CYCLE_STATUS_LABELS: Record<CycleStatus, string> = {
  PLANNED: 'Planned',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  ABORTED: 'Aborted',
};

/** `fill` paints the progress bar, `icon` the icon; the label always stands beside them. */
export const RESULT_DISPLAY: Record<ExecutionStatus, { label: string; Icon: LucideIcon; icon: string; fill: string }> = {
  PASSED: { label: 'Passed', Icon: CheckCircle2, icon: 'text-green-600 dark:text-green-500', fill: 'bg-[#0aac23]' },
  FAILED: { label: 'Failed', Icon: XCircle, icon: 'text-red-600 dark:text-red-500', fill: 'bg-[#dc3c3d]' },
  BLOCKED: { label: 'Blocked', Icon: AlertTriangle, icon: 'text-amber-600 dark:text-amber-500', fill: 'bg-[#fbb315]' },
  SKIPPED: { label: 'Skipped', Icon: PauseCircle, icon: 'text-sidebar-foreground', fill: 'bg-gray-400' },
  PENDING: { label: 'Pending', Icon: Clock, icon: 'text-sidebar-foreground', fill: 'bg-transparent' },
};

export const RESULT_ORDER: readonly ExecutionStatus[] = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'PENDING'];

export const countOf = (stats: TestCycleStats, status: ExecutionStatus): number =>
  ({
    PASSED: stats.passedCount,
    FAILED: stats.failedCount,
    BLOCKED: stats.blockedCount,
    SKIPPED: stats.skippedCount,
    PENDING: stats.pendingCount,
  })[status];

export const isCycleOpen = (status: CycleStatus): boolean => status === 'PLANNED' || status === 'IN_PROGRESS';

export const describeProgress = (stats: TestCycleStats): string =>
  RESULT_ORDER.map((status) => `${countOf(stats, status)} ${RESULT_DISPLAY[status].label.toLowerCase()}`).join(', ');
