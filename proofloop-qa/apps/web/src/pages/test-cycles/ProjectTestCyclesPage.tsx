import { useCallback, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, History, Loader2, Plus } from 'lucide-react';
import Pager from '@/components/api-intelligence/Pager';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import CreateTestCycleModal from '@/components/test-cycles/CreateTestCycleModal';
import CycleCard from '@/components/test-cycles/CycleCard';
import { CYCLE_STATUS_LABELS } from '@/components/test-cycles/cycle-display';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProject } from '@/lib/api/projects';
import { getProjectTestCyclePage, getTestCycleSummary, type CycleStatus } from '@/lib/api/test-cycles';
import { canManageTestCycles } from '@/lib/permissions';

const PAGE_SIZE = 20;
const STATUSES = Object.keys(CYCLE_STATUS_LABELS) as CycleStatus[];

/** Status filter and page live in the URL, so they survive opening a cycle and going back. */
export default function ProjectTestCyclesPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [isCreating, setIsCreating] = useState(false);
  const [version, setVersion] = useState(0);

  const status = STATUSES.find((item) => item === params.get('status'));
  const offset = Math.max(0, Math.floor(Number(params.get('offset'))) || 0);
  const load = useCallback(
    () => Promise.all([getProject(projectId), getTestCycleSummary(projectId), getProjectTestCyclePage(projectId, { status, limit: PAGE_SIZE, offset })]),
    [projectId, status, offset],
  );
  const { data, error, isLoading } = useLoad(load, version);

  const canManage = canManageTestCycles(user?.role);
  const show = (next: CycleStatus | undefined, nextOffset = 0) =>
    setParams({ ...(next ? { status: next } : {}), ...(nextOffset ? { offset: String(nextOffset) } : {}) });

  if (!data) {
    return error ? (
      <ErrorAlert message={getApiErrorMessage(error, 'Failed to load test cycles')} />
    ) : (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading test cycles">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const [project, summary, page] = data;
  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {project.name}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Test Execution Cycles</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Group test cases into manual test runs, track execution passes and defects.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/projects/${projectId}/regression`}>Regression analysis</Link>
          </Button>
          {canManage && (
            <Button onClick={() => setIsCreating(true)}>
              <Plus aria-hidden="true" /> New Test Cycle
            </Button>
          )}
        </div>
      </div>

      <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
        {[undefined, ...STATUSES].map((item) => (
          <Button key={item ?? 'ALL'} size="sm" variant={item === status ? 'secondary' : 'ghost'} aria-pressed={item === status} className="border border-border" onClick={() => show(item)}>
            {item ? `${CYCLE_STATUS_LABELS[item]} (${summary.byStatus[item]})` : `All (${summary.total})`}
          </Button>
        ))}
      </div>

      {page.items.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 p-4 text-center">
          <History className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
          <h2 className="text-lg font-medium text-foreground">No test execution cycles found</h2>
          <p className="mt-1 text-sm text-sidebar-foreground">
            {status || offset ? 'No cycle matches this filter.' : canManage ? 'Create a cycle to begin executing test cases.' : 'No cycles configured yet.'}
          </p>
          {(status || offset > 0) && (
            <Button className="mt-4" variant="outline" onClick={() => show(undefined)}>
              Show all cycles
            </Button>
          )}
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-5 md:grid-cols-2 ${isLoading ? 'opacity-60' : ''}`} aria-busy={isLoading}>
          {page.items.map((cycle) => (
            <CycleCard key={cycle.id} cycle={cycle} />
          ))}
        </div>
      )}
      <Pager offset={offset} pageSize={PAGE_SIZE} total={page.total} onChange={(next) => show(status, next)} />

      {isCreating && (
        <CreateTestCycleModal
          projectId={projectId}
          onClose={() => setIsCreating(false)}
          onSuccess={() => {
            show(undefined); // a filter could hide the new cycle
            setVersion((current) => current + 1);
          }}
        />
      )}
    </div>
  );
}
