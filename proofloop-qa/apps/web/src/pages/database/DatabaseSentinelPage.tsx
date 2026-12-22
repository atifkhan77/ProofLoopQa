import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Database } from 'lucide-react';
import { inputClass, labelClass, panelClass } from '@/components/database/check-display';
import DatabaseWorkspace from '@/components/database/DatabaseWorkspace';
import { EmptyState, Loading, Notice } from '@/components/database/Notice';
import { useLoad } from '@/components/database/use-load';
import { useAuth } from '@/contexts/auth-context';
import { getEnvironments, type Environment } from '@/lib/api/environments';
import { getProjects } from '@/lib/api/projects';
import { getApiErrorMessage } from '@/lib/api-error';
import { canManageDatabaseConnection, canQueryDatabase } from '@/lib/permissions';

const NO_ENVIRONMENTS: Environment[] = [];

/** /database starts with the first project, /projects/:projectId/database with the given one. */
export default function DatabaseSentinelPage() {
  const { projectId: routeProjectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: projects, error: projectsError } = useLoad(getProjects);
  const projectId = routeProjectId ?? projects?.[0]?.id ?? '';

  const loadEnvironments = useCallback(async () => (projectId ? getEnvironments(projectId) : NO_ENVIRONMENTS), [projectId]);
  const { data, error: environmentsError, isLoading } = useLoad(loadEnvironments);
  const environments = isLoading || !data ? NO_ENVIRONMENTS : data;
  const [selectedId, setSelectedId] = useState('');
  const environment = environments.find(({ id }) => id === selectedId) ?? environments[0] ?? null;
  const error = projectsError ?? environmentsError;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 border-b border-border pb-5">
        <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-500">
          <Database className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Database Sentinel</h1>
          <p className="text-sm text-sidebar-foreground">Query a target database without being able to change it, and verify its data with saved checks.</p>
        </div>
      </div>

      {error !== null && <Notice tone="error">{getApiErrorMessage(error, 'Failed to load projects and environments')}</Notice>}
      {projects?.length === 0 && <EmptyState>Create a project with an environment to use Database Sentinel.</EmptyState>}

      <section aria-label="Target scope" className={`${panelClass} grid grid-cols-1 gap-4 sm:grid-cols-2`}>
        <div>
          <label htmlFor="db-project" className={labelClass}>
            Project
          </label>
          <select
            id="db-project"
            value={projectId}
            disabled={!projects?.length}
            onChange={(event) => void navigate(`/projects/${encodeURIComponent(event.target.value)}/database`)}
            className={inputClass}
          >
            {projects?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="db-environment" className={labelClass}>
            Environment
          </label>
          <select
            id="db-environment"
            value={environment?.id ?? ''}
            disabled={environments.length === 0}
            onChange={(event) => setSelectedId(event.target.value)}
            className={inputClass}
          >
            {environments.length === 0 && <option value="">No environments</option>}
            {environments.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {isLoading && error === null ? (
        <Loading label="Loading environments..." />
      ) : (
        <DatabaseWorkspace
          key={environment?.id ?? 'none'}
          environmentId={environment?.id ?? null}
          canConfigure={canManageDatabaseConnection(user?.role)}
          canQuery={canQueryDatabase(user?.role)}
        />
      )}
    </div>
  );
}
