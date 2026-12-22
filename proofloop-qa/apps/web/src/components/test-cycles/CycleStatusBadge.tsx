import type { CycleStatus } from '@/lib/api/test-cycles';
import { CYCLE_STATUS_LABELS } from './cycle-display';

const COLORS: Record<CycleStatus, string> = {
  PLANNED: 'bg-yellow-500/10 text-yellow-800 border-yellow-500/30 dark:text-yellow-400',
  IN_PROGRESS: 'bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400',
  COMPLETED: 'bg-green-500/10 text-green-800 border-green-500/30 dark:text-green-400',
  ABORTED: 'bg-sidebar-accent text-sidebar-foreground border-border',
};

export default function CycleStatusBadge({ status }: { status: CycleStatus }) {
  return (
    <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${COLORS[status]}`}>
      {CYCLE_STATUS_LABELS[status]}
    </span>
  );
}
