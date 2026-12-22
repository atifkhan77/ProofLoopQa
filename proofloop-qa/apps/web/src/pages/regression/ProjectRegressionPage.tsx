import { useCallback } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import CompareView from '@/components/regression/CompareView';
import StabilityView from '@/components/regression/StabilityView';
import SuiteBuilder from '@/components/regression/SuiteBuilder';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProject } from '@/lib/api/projects';
import { canManageTestCycles } from '@/lib/permissions';

const VIEWS = { suite: 'Suite selection', stability: 'Stability', compare: 'Compare cycles' } as const;
type View = keyof typeof VIEWS;

/** The view and the compared cycles live in the URL, so a comparison can be shared. */
export default function ProjectRegressionPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const load = useCallback(() => getProject(projectId), [projectId]);
  const { data: project, error } = useLoad(load);

  const requested = params.get('view') ?? '';
  const view: View = Object.hasOwn(VIEWS, requested) ? (requested as View) : 'suite';

  if (error) return <ErrorAlert message={getApiErrorMessage(error, 'Failed to load the project')} />;
  if (!project) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading regression analysis">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {project.name}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Regression Intelligence</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Choose what to re-test, find unstable tests and compare test cycles.</p>
        </div>
        <Button asChild variant="outline">
          <Link to={`/projects/${projectId}/test-cycles`}>Test cycles</Link>
        </Button>
      </div>

      <div role="group" aria-label="View" className="flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((name) => (
          <Button
            key={name}
            variant={view === name ? 'secondary' : 'ghost'}
            aria-pressed={view === name}
            className={view === name ? 'border border-foreground/40' : 'border border-transparent'}
            onClick={() => setParams(name === 'suite' ? {} : { view: name })}
          >
            {VIEWS[name]}
          </Button>
        ))}
      </div>

      {view === 'suite' && <SuiteBuilder key={projectId} projectId={projectId} canCreate={canManageTestCycles(user?.role)} />}
      {view === 'stability' && <StabilityView projectId={projectId} />}
      {view === 'compare' && (
        <CompareView
          projectId={projectId}
          base={params.get('base')}
          target={params.get('target')}
          onChange={(pair) => setParams({ view: 'compare', ...pair })}
        />
      )}
    </div>
  );
}
