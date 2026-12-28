import { useCallback, useEffect, useState } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import EvidenceFiltersBar from '@/components/evidence/EvidenceFiltersBar';
import RunEvidence from '@/components/evidence/RunEvidence';
import RunList from '@/components/evidence/RunList';
import { useEvidenceParams } from '@/components/evidence/use-evidence-params';
import { useLoad } from '@/components/risks/use-load';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProjectEvidence } from '@/lib/api/evidence';
import { getProjects } from '@/lib/api/projects';

const PAGE_SIZE = 20;

export default function EvidenceExplorerPage() {
  const { projectId: routeProjectId } = useParams();
  const navigate = useNavigate();
  const { data: projects, error } = useLoad(getProjects);
  const projectId = routeProjectId ?? projects?.[0]?.id;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <Camera className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Evidence Explorer</h1>
            <p className="text-sm text-sidebar-foreground">
              Screenshots, videos, traces and logs of real automation runs. Traces can contain request headers and session data, so
              viewers cannot download them.
            </p>
          </div>
        </div>
        <label className="w-full shrink-0 text-xs font-medium text-sidebar-foreground sm:w-64">
          Project
          <select
            value={projectId ?? ''}
            disabled={!projects?.length}
            onChange={(event) => void navigate(`/projects/${event.target.value}/evidence`)}
            className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            {projects?.length === 0 && <option value="">No projects found</option>}
            {projects?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
      </header>
      {error ? <ErrorNotice message={getApiErrorMessage(error, 'Failed to load projects')} /> : null}
      {projectId && <ProjectEvidence key={projectId} projectId={projectId} />}
    </div>
  );
}

/** Everything below the project choice; starts fresh for each project. */
function ProjectEvidence({ projectId }: { projectId: string }) {
  const { filters, hasFilters, page, runId, update } = useEvidenceParams();
  const [version, setVersion] = useState(0);
  const load = useCallback(() => getProjectEvidence(projectId, filters, PAGE_SIZE, (page - 1) * PAGE_SIZE), [projectId, filters, page]);
  const { data, error, isLoading } = useLoad(load, version);
  const selectedId = runId ?? data?.items[0]?.id ?? null;
  const lastPage = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : page;

  // An outdated link points behind the last page: go there instead of showing an empty list.
  useEffect(() => {
    if (!isLoading && page > lastPage) update({ page: String(lastPage) }, { replace: true });
  }, [isLoading, page, lastPage, update]);

  return (
    <div className="space-y-4">
      <EvidenceFiltersBar projectId={projectId} filters={filters} hasFilters={hasFilters} onChange={update} />
      <Button variant="outline" size="sm" onClick={() => setVersion((current) => current + 1)} disabled={isLoading}>
        <RefreshCw aria-hidden="true" /> Refresh
      </Button>
      {error ? <ErrorNotice message={getApiErrorMessage(error, 'Failed to load the runs')} /> : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <RunList
              page={data}
              pageNumber={page}
              pageSize={PAGE_SIZE}
              isLoading={isLoading}
              hasFilters={hasFilters}
              selectedId={selectedId}
              onSelect={(run) => update({ run })}
              onPage={(next) => update({ page: String(next), run: undefined })}
            />
          </div>
          <div className="min-w-0 rounded-xl border border-border bg-sidebar p-4 sm:p-6 lg:col-span-8">
            {selectedId ? (
              <RunEvidence key={selectedId} executionId={selectedId} version={version} />
            ) : (
              <p className="py-16 text-center text-sm text-sidebar-foreground">Select a run to see its files and console log.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
