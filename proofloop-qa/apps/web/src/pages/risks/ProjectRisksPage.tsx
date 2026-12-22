import { useCallback, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import CreateRiskModal from '@/components/risks/CreateRiskModal';
import ErrorAlert from '@/components/risks/ErrorAlert';
import RiskAnalysis from '@/components/risks/RiskAnalysis';
import RiskDetailDialog from '@/components/risks/RiskDetailDialog';
import RiskRegister from '@/components/risks/RiskRegister';
import { ACTIVE_STATUSES } from '@/components/risks/risk-display';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { getApiStatus } from '@/lib/api-error';
import { getModules, getProject } from '@/lib/api/projects';
import { getProjectRequirements } from '@/lib/api/requirements';
import type { RiskQuery } from '@/lib/api/risks';
import { canAcceptRisk, canCreateRisk } from '@/lib/permissions';

const QUERY_KEYS = ['level', 'status', 'moduleId', 'requirementId', 'probability', 'impact', 'q', 'sort', 'order'] as const;

function readQuery(params: URLSearchParams): RiskQuery {
  return Object.fromEntries(QUERY_KEYS.flatMap((key) => (params.get(key) ? [[key, params.get(key)]] : [])));
}

/**
 * Risk register and analysis of one project. View, filters, page and the open risk live in the URL,
 * so they survive a reload and can be shared.
 */
export default function ProjectRisksPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [isCreating, setIsCreating] = useState(false);
  const [version, setVersion] = useState(0);
  const load = useCallback(
    () => Promise.all([getProject(projectId), getProjectRequirements(projectId), getModules(projectId)]),
    [projectId],
  );
  const { data, error } = useLoad(load);

  // Opening a risk must not re-run the list request, so the query depends on its own keys only.
  const queryText = JSON.stringify(readQuery(params));
  const query = useMemo(() => JSON.parse(queryText) as RiskQuery, [queryText]);

  const patchParams = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  };
  const refresh = () => setVersion((current) => current + 1);

  if (error) {
    return (
      <div className="space-y-4">
        <Link to="/" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to Dashboard
        </Link>
        <ErrorAlert message={getApiStatus(error) === 404 ? 'Project not found' : 'Failed to load risks'} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading risks">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const [project, requirements, modules] = data;
  const view = params.get('view') === 'analysis' ? 'analysis' : 'register';
  const riskId = params.get('risk');
  const canEdit = canCreateRisk(user?.role);

  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {project.name}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Risk Register</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Project-wide risk analysis and mitigation tracking.</p>
        </div>
        {canEdit && (
          <Button onClick={() => setIsCreating(true)}>
            <Plus aria-hidden="true" /> New Risk
          </Button>
        )}
      </div>

      <div role="group" aria-label="View" className="flex gap-2">
        {(['register', 'analysis'] as const).map((name) => (
          <Button
            key={name}
            variant={view === name ? 'secondary' : 'ghost'}
            aria-pressed={view === name}
            className={view === name ? 'border border-foreground/40' : 'border border-transparent'}
            onClick={() => patchParams({ view: name === 'analysis' ? name : undefined })}
          >
            {name === 'register' ? 'Register' : 'Analysis'}
          </Button>
        ))}
      </div>

      {view === 'register' ? (
        <RiskRegister
          projectId={projectId}
          query={query}
          page={Math.max(1, Math.floor(Number(params.get('page'))) || 1)}
          version={version}
          modules={modules}
          requirements={requirements}
          onQueryChange={(changes) => patchParams({ ...changes, page: undefined })}
          onPageChange={(page) => patchParams({ page: String(page) })}
          onClear={() => setParams({})}
          onOpen={(id) => patchParams({ risk: id })}
        />
      ) : (
        <RiskAnalysis
          projectId={projectId}
          version={version}
          onSelectCell={(probability, impact) =>
            setParams({ probability: String(probability), impact: String(impact), status: ACTIVE_STATUSES })
          }
          onSelectRequirement={(requirementId) => setParams({ requirementId, status: ACTIVE_STATUSES })}
          onOpen={(id) => patchParams({ risk: id })}
        />
      )}

      {canEdit && isCreating && (
        <CreateRiskModal
          onClose={() => setIsCreating(false)}
          onCreated={() => {
            // A filter could hide the new risk.
            setParams(view === 'analysis' ? { view } : {});
            refresh();
          }}
          requirements={requirements}
        />
      )}
      {riskId && (
        <RiskDetailDialog
          key={riskId}
          riskId={riskId}
          canEdit={canEdit}
          canAccept={canAcceptRisk(user?.role)}
          onClose={() => patchParams({ risk: undefined })}
          onChanged={refresh}
          onDeleted={() => {
            patchParams({ risk: undefined, page: undefined });
            refresh();
          }}
        />
      )}
    </div>
  );
}
