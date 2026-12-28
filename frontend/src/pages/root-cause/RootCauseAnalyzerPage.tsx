import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { Microscope } from 'lucide-react';
import ClustersView from '@/components/root-cause/ClustersView';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import TargetList from '@/components/root-cause/TargetList';
import TargetReport, { type Target } from '@/components/root-cause/TargetReport';
import { useLoad } from '@/components/risks/use-load';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-error';
import { getAiStatus } from '@/lib/api/ai';
import { getProjects } from '@/lib/api/projects';
import { canManageDefects } from '@/lib/permissions';

type View = 'defect' | 'run' | 'clusters';
const VIEWS: { view: View; label: string }[] = [
  { view: 'defect', label: 'Defects' },
  { view: 'run', label: 'Failed runs' },
  { view: 'clusters', label: 'Failure patterns' },
];

export default function RootCauseAnalyzerPage() {
  const { projectId: routeProjectId } = useParams();
  const [chosenId, setChosenId] = useState<string | null>(routeProjectId ?? null);
  const { data: projects, error } = useLoad(getProjects);
  const projectId = chosenId ?? projects?.[0]?.id;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <Microscope className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Root Cause Analyzer</h1>
            <p className="text-sm text-sidebar-foreground">Classifies failures from their real errors and logs, and shows the evidence.</p>
          </div>
        </div>
        <label className="w-full text-xs font-medium text-sidebar-foreground sm:w-64">
          Project
          <select
            value={projectId ?? ''}
            disabled={!projects?.length}
            onChange={(event) => setChosenId(event.target.value)}
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            {projects?.length === 0 && <option value="">No projects found</option>}
            {projects?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
      </header>
      {error ? <ErrorNotice message={getApiErrorMessage(error, 'Failed to load projects')} /> : null}
      <Workspace key={projectId} projectId={projectId} />
    </div>
  );
}

/** Everything below the project choice; starts fresh for each project. */
function Workspace({ projectId }: { projectId: string | undefined }) {
  const { user } = useAuth();
  const canWrite = canManageDefects(user?.role);
  const [view, setView] = useState<View>('defect');
  const [target, setTarget] = useState<Target | null>(null);
  const [version, setVersion] = useState(0);
  const { data: ai } = useLoad(getAiStatus);
  const refreshList = useCallback(() => setVersion((current) => current + 1), []);

  const show = (next: View) => {
    setView(next);
    setTarget(null);
  };

  return (
    <>
      <div role="group" aria-label="View" className="flex flex-wrap gap-1 rounded-lg border border-border bg-sidebar p-1 sm:w-fit">
        {VIEWS.map(({ view: value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => show(value)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === value ? 'bg-primary text-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {projectId && view === 'clusters' && (
        <ClustersView
          projectId={projectId}
          canReport={canWrite}
          onOpenRun={(run) => {
            setView('run');
            setTarget(run);
          }}
        />
      )}
      {projectId && view !== 'clusters' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <TargetList key={view} kind={view} projectId={projectId} selectedId={target?.id ?? null} version={version} onSelect={setTarget} />
          </div>
          <div className="min-w-0 rounded-xl border border-border bg-sidebar p-4 sm:p-6 lg:col-span-8">
            {target ? (
              <TargetReport key={target.id} target={target} canAnalyse={canWrite} ai={ai} onAnalysed={refreshList} />
            ) : (
              <p className="py-16 text-center text-sm text-sidebar-foreground">Select an entry from the list to see its analysis.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
