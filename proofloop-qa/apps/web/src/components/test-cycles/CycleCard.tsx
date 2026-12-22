import { Play } from 'lucide-react';
import { Link } from 'react-router';
import type { TestCycle } from '@/lib/api/test-cycles';
import CycleProgress from './CycleProgress';
import CycleStatusBadge from './CycleStatusBadge';

export default function CycleCard({ cycle }: { cycle: TestCycle }) {
  return (
    <article className="flex min-w-0 flex-col justify-between rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-foreground">{cycle.cycleId}</span>
              <CycleStatusBadge status={cycle.status} />
            </div>
            <h2 className="mt-1 break-words text-base font-bold text-foreground">{cycle.name}</h2>
          </div>
          {cycle.environment && (
            <span className="shrink-0 rounded bg-sidebar-accent px-2 py-1 text-xs font-medium text-sidebar-foreground">{cycle.environment.name}</span>
          )}
        </div>
        {cycle.description && <p className="mt-1 line-clamp-2 text-xs text-sidebar-foreground">{cycle.description}</p>}
        <div className="mt-4">
          <CycleProgress stats={cycle.stats} />
        </div>
      </div>
      <div className="mt-5 flex items-center justify-between border-t border-border pt-3">
        <span className="text-xs text-sidebar-foreground">Created {new Date(cycle.createdAt).toLocaleDateString()}</span>
        <Link
          to={`/test-cycles/${cycle.id}`}
          className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-sidebar-accent"
        >
          <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Open Runner<span className="sr-only"> for {cycle.cycleId}</span>
        </Link>
      </div>
    </article>
  );
}
