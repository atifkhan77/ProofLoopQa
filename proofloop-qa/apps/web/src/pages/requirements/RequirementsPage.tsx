import { useCallback, useEffect, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router';
import { Plus, FileText, ArrowLeft, Loader2, Sparkles } from 'lucide-react';
import ModuleActions from '@/components/modules/ModuleActions';
import { ErrorAlert } from '@/components/requirements/ModalShell';
import { Pill } from '@/components/requirements/Pill';
import RequirementDetailDialog from '@/components/requirements/RequirementDetailDialog';
import RequirementFormModal from '@/components/requirements/RequirementFormModal';
import { Pager, RequirementFilterBar } from '@/components/requirements/RequirementListControls';
import { PRIORITY_BADGE, STATUS_BADGE, STATUS_LABEL } from '@/components/requirements/styles';
import { useRequirementList } from '@/components/requirements/use-requirement-list';
import { useAuth } from '@/contexts/auth-context';
import { generateTestCases } from '@/lib/api/ai';
import { getModule, type Module } from '@/lib/api/projects';
import { getModuleRequirementPage, type Requirement, type RequirementFilters } from '@/lib/api/requirements';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { canCreateRequirement, canLeadRequirements } from '@/lib/permissions';

/** Passed via <Link state> from ProjectDetailPage. Absent on a fresh tab / direct visit. */
export interface RequirementsLinkState {
  projectId?: string;
  projectName?: string;
  moduleName?: string;
}

interface ModuleContext {
  moduleName: string;
  projectId: string;
  projectName: string;
}

function contextFromState(state: RequirementsLinkState | null): ModuleContext | null {
  return state?.moduleName && state.projectId && state.projectName
    ? { moduleName: state.moduleName, projectId: state.projectId, projectName: state.projectName }
    : null;
}

/** Router state first (no extra request); otherwise filled from GET /modules/:id. */
function useModuleContext(moduleId: string, state: RequirementsLinkState | null) {
  const [moduleContext, setModuleContext] = useState<ModuleContext | null>(() => contextFromState(state));
  // Stable boolean dependency: whether navigation already supplied the context.
  const hasStateContext = contextFromState(state) !== null;

  useEffect(() => {
    if (hasStateContext) return;
    getModule(moduleId)
      .then((mod) => setModuleContext({ moduleName: mod.name, projectId: mod.project.id, projectName: mod.project.name }))
      // Breadcrumb is cosmetic: a failure here must not hide the requirements.
      .catch(() => setModuleContext(null));
  }, [moduleId, hasStateContext]);

  return [moduleContext, setModuleContext] as const;
}

export default function RequirementsPage() {
  const { moduleId = '' } = useParams<{ moduleId: string }>();
  const { state } = useLocation() as { state: RequirementsLinkState | null };
  const navigate = useNavigate();
  const { user } = useAuth();
  const [moduleContext, setModuleContext] = useModuleContext(moduleId, state);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [openRequirementId, setOpenRequirementId] = useState<string | null>(null);

  const fetchPage = useCallback(
    (filters: RequirementFilters, limit: number, offset: number) =>
      getModuleRequirementPage(moduleId, { q: filters.q, status: filters.status, priority: filters.priority }, limit, offset),
    [moduleId],
  );
  const list = useRequirementList(fetchPage);
  const allowCreate = canCreateRequirement(user?.role);

  useEffect(() => {
    if (!list.isLoading) setHasLoaded(true);
  }, [list.isLoading]);

  const handleModuleUpdated = ({ name }: Module) => {
    if (!moduleContext) return;
    const next = { ...moduleContext, moduleName: name };
    setModuleContext(next);
    // Router state survives a reload and would bring the old name back.
    navigate('.', { replace: true, state: next });
  };

  // Dashboard fallback only if both router state and GET /modules/:id are unavailable.
  const backLink = (
    <Link
      to={moduleContext ? `/projects/${moduleContext.projectId}` : '/'}
      className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground"
    >
      <ArrowLeft className="mr-2 h-4 w-4" /> Back to {moduleContext?.projectName ?? 'Dashboard'}
    </Link>
  );

  // Full-page loader only for the first load: later ones must not unmount the filter being typed in.
  if (!hasLoaded) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading requirements">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (list.error) {
    return (
      <div className="space-y-4">
        {backLink}
        <ErrorAlert message={getApiStatus(list.error) === 404 ? 'Module not found' : 'Failed to load requirements'} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {backLink}

      <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-foreground [overflow-wrap:anywhere]">
            {moduleContext ? `${moduleContext.moduleName} Requirements` : 'Module Requirements'}
          </h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Define and track the specifications for this module.</p>
        </div>
        {allowCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <ModuleActions
              moduleId={moduleId}
              canDelete={canLeadRequirements(user?.role)}
              onUpdated={handleModuleUpdated}
              onDeleted={() => navigate(moduleContext ? `/projects/${moduleContext.projectId}` : '/')}
            />
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="flex items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <Plus className="mr-2 h-4 w-4" />
              New Requirement
            </button>
          </div>
        )}
      </div>

      {(list.total > 0 || list.hasFilters) && <RequirementFilterBar filters={list.filters} onChange={list.setFilters} />}

      {list.rows.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 p-4 text-center">
          <FileText className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" />
          <h3 className="text-lg font-medium text-foreground">{list.hasFilters ? 'No matching requirements' : 'No requirements yet'}</h3>
          <p className="mt-1 text-sm text-sidebar-foreground">
            {list.hasFilters ? 'Change or clear the filters.' : 'Start defining the business logic for this module.'}
          </p>
        </div>
      ) : (
        <RequirementsTable rows={list.rows} isBusy={list.isLoading} canGenerate={allowCreate} onOpen={setOpenRequirementId} onGenerated={list.reload} />
      )}
      <Pager page={list.page} total={list.total} onChange={list.setPage} />

      <RequirementDetailDialog requirementId={openRequirementId} onClose={() => setOpenRequirementId(null)} onChanged={list.reload} />
      {allowCreate && (
        <RequirementFormModal moduleId={moduleId} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSaved={list.reload} />
      )}
    </div>
  );
}

const HEADER_CELL = 'px-6 py-3 text-xs font-medium uppercase tracking-wider text-sidebar-foreground';

interface RequirementsTableProps {
  rows: Requirement[];
  isBusy: boolean;
  canGenerate: boolean;
  onOpen: (id: string) => void;
  onGenerated: () => void;
}

function RequirementsTable({ rows, isBusy, canGenerate, onOpen, onGenerated }: RequirementsTableProps) {
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async (id: string) => {
    setGeneratingId(id);
    setError(null);
    try {
      const { savedTestCases, warning } = await generateTestCases(id, true);
      if (savedTestCases.length > 0) onGenerated();
      // AI drafts are never saved without a review.
      else setError(warning ?? 'No test cases were saved. Review the drafts in AI QA Brain.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to generate test cases'));
    } finally {
      setGeneratingId(null);
    }
  };

  return (
    <>
      {error && <ErrorAlert message={error} />}
      <div className="overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm" aria-busy={isBusy}>
        <table className="min-w-full divide-y divide-border">
          <thead className="bg-sidebar-accent">
            <tr>
              <th scope="col" className={`${HEADER_CELL} text-left`}>ID</th>
              <th scope="col" className={`${HEADER_CELL} text-left`}>Title</th>
              <th scope="col" className={`${HEADER_CELL} text-left`}>Priority</th>
              <th scope="col" className={`${HEADER_CELL} text-left`}>Criticality</th>
              <th scope="col" className={`${HEADER_CELL} text-center`}>Tests</th>
              <th scope="col" className={`${HEADER_CELL} text-left`}>Status</th>
              <th scope="col" className={`${HEADER_CELL} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-sidebar">
            {rows.map((req) => (
              <tr key={req.id} className="transition-colors hover:bg-sidebar-accent/50">
                <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-foreground">{req.reqId}</td>
                <td className="max-w-xs truncate px-6 py-4 text-sm" title={req.title}>
                  <button type="button" onClick={() => onOpen(req.id)} className="text-left font-medium text-primary hover:underline">{req.title}</button>
                </td>
                <td className="whitespace-nowrap px-6 py-4 text-sm"><Pill tone={PRIORITY_BADGE[req.priority]}>{req.priority}</Pill></td>
                <td className="whitespace-nowrap px-6 py-4 text-sm text-sidebar-foreground">{req.businessCriticality}</td>
                <td className="whitespace-nowrap px-6 py-4 text-center text-sm text-sidebar-foreground">{req._count?.testCases ?? 0}</td>
                <td className="whitespace-nowrap px-6 py-4 text-sm"><Pill tone={STATUS_BADGE[req.status]}>{STATUS_LABEL[req.status]}</Pill></td>
                <td className="whitespace-nowrap px-6 py-4 text-right text-sm">
                  {canGenerate && (
                    <button
                      type="button"
                      onClick={() => void handleGenerate(req.id)}
                      disabled={generatingId !== null}
                      className="inline-flex items-center gap-1 rounded bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                      title="Generate draft test cases with AI QA Brain and save them to the project"
                    >
                      {generatingId === req.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      AI Tests
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
