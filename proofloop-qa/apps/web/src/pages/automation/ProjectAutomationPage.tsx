import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router';
import { ArrowLeft, Loader2, AlertCircle, Bot, Globe, Plus } from 'lucide-react';
import {
  getAutomationProjects,
  deleteAutomationProject,
  getEnvironments,
  type AutomationProject,
  type AutomationExecution,
  type Environment,
} from '@/lib/api/automation';
import { getProject } from '@/lib/api/projects';
import { getApiStatus } from '@/lib/api-error';
import { canCreateEnvironment, canDeleteAutomationProject, canManageAutomation } from '@/lib/permissions';
import { useAuth } from '@/contexts/auth-context';
import ManageEnvironmentsModal from '@/components/automation/ManageEnvironmentsModal';
import TriggerExecutionModal from '@/components/automation/TriggerExecutionModal';
import AutomationProjectCard from '@/components/automation/AutomationProjectCard';
import AutomationProjectModal from '@/components/automation/AutomationProjectModal';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import ScriptsModal from '@/components/automation/ScriptsModal';

export default function ProjectAutomationPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();

  const [automationProjects, setAutomationProjects] = useState<AutomationProject[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [projectName, setProjectName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isEnvModalOpen, setIsEnvModalOpen] = useState(false);
  /** null = closed, 'new' = create, else the automation project being edited. */
  const [formTarget, setFormTarget] = useState<AutomationProject | 'new' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AutomationProject | null>(null);
  const [triggerTarget, setTriggerTarget] = useState<{ id: string; name: string } | null>(null);
  const [scriptsTarget, setScriptsTarget] = useState<{ id: string; name: string } | null>(null);
  /** Runs triggered per automation project: a change reloads an open history. */
  const [reloadKeys, setReloadKeys] = useState<Record<string, number>>({});

  const allowAutomation = canManageAutomation(user?.role);
  const allowEnvironments = canCreateEnvironment(user?.role);

  useEffect(() => {
    const fetchData = async () => {
      if (!projectId) return;
      try {
        // Environments are loaded here (not in the modal) so the Run dialog always has them.
        const [autoData, projectData, envData] = await Promise.all([
          getAutomationProjects(projectId),
          getProject(projectId),
          getEnvironments(projectId),
        ]);
        setAutomationProjects(autoData);
        setProjectName(projectData.name);
        setEnvironments(envData);
      } catch (err) {
        setError(getApiStatus(err) === 404 ? 'Project not found' : 'Failed to load Automation Lab');
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [projectId]);

  const changeCount = (automationProjectId: string, change: Partial<NonNullable<AutomationProject['_count']>>) => {
    setAutomationProjects((prev) =>
      prev.map((p) => (p.id === automationProjectId ? { ...p, _count: { executions: 0, scripts: 0, ...p._count, ...change } } : p)),
    );
  };

  const handleExecutionStarted = ({ automationProjectId: id }: AutomationExecution) => {
    const executions = automationProjects.find((p) => p.id === id)?._count?.executions ?? 0;
    changeCount(id, { executions: executions + 1 });
    setReloadKeys((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
  };

  const handleEnvironmentCreated = (env: Environment) => {
    setEnvironments((prev) => [...prev, env].sort((a, b) => a.name.localeCompare(b.name)));
  };

  /** New ones go first, matching the API's createdAt desc ordering. */
  const handleAutomationProjectSaved = (saved: AutomationProject) => {
    setAutomationProjects((prev) =>
      prev.some((p) => p.id === saved.id)
        ? prev.map((p) => (p.id === saved.id ? { ...p, ...saved } : p))
        : [{ ...saved, _count: { executions: 0, scripts: 0 } }, ...prev],
    );
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await deleteAutomationProject(deleteTarget.id);
    setAutomationProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading Automation Lab">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Link to="/" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard
        </Link>
        <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-4 text-red-500" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span className="text-sm font-medium">{error}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to {projectName}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Automation Lab</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Generate Playwright scripts from test cases, then run them with your repository's tests in a Docker sandbox.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {allowEnvironments && (
            <button
              type="button"
              onClick={() => setIsEnvModalOpen(true)}
              className="flex items-center rounded-md border border-border bg-sidebar px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-sidebar-accent"
            >
              <Globe className="mr-2 h-4 w-4 text-primary" aria-hidden="true" /> Environments
            </button>
          )}
          {allowAutomation && (
            <button
              type="button"
              onClick={() => setFormTarget('new')}
              className="flex items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> New Automation Project
            </button>
          )}
        </div>
      </div>

      {automationProjects.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50">
          <Bot className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" />
          <h3 className="text-lg font-medium text-foreground">No Automation Projects</h3>
          <p className="mt-1 text-sm text-sidebar-foreground">{allowAutomation ? 'Create one with a repository or with scripts generated from your test cases.' : 'Nobody has set up automation for this project yet.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {automationProjects.map((proj) => (
            <AutomationProjectCard
              key={proj.id}
              project={proj}
              environments={environments}
              canManage={allowAutomation}
              canDelete={canDeleteAutomationProject(user?.role)}
              reloadKey={reloadKeys[proj.id] ?? 0}
              onScripts={() => setScriptsTarget({ id: proj.id, name: proj.name })}
              onRun={() => setTriggerTarget({ id: proj.id, name: proj.name })}
              onEdit={() => setFormTarget(proj)}
              onDelete={() => setDeleteTarget(proj)}
            />
          ))}
        </div>
      )}

      {projectId && allowEnvironments && (
        <ManageEnvironmentsModal
          projectId={projectId}
          isOpen={isEnvModalOpen}
          onClose={() => setIsEnvModalOpen(false)}
          environments={environments}
          onEnvironmentCreated={handleEnvironmentCreated}
          onEnvironmentUpdated={(env) => setEnvironments((prev) => prev.map((e) => (e.id === env.id ? env : e)))}
          onEnvironmentDeleted={(id) => setEnvironments((prev) => prev.filter((e) => e.id !== id))}
        />
      )}

      {projectId && formTarget && (
        <AutomationProjectModal
          projectId={projectId}
          project={formTarget === 'new' ? null : formTarget}
          onClose={() => setFormTarget(null)}
          onSaved={handleAutomationProjectSaved}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Delete ${deleteTarget?.name ?? 'automation project'}?`}
        description={`This also deletes its ${deleteTarget?._count?.executions ?? 0} run(s) and ${deleteTarget?._count?.scripts ?? 0} script(s), and stops runs in progress. It cannot be undone.`}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />

      {projectId && (
        <ScriptsModal
          projectId={projectId}
          target={scriptsTarget}
          canEdit={allowAutomation}
          onClose={() => setScriptsTarget(null)}
          onCountChange={(id, scripts) => changeCount(id, { scripts })}
        />
      )}

      {allowAutomation && (
        <TriggerExecutionModal
          target={triggerTarget}
          onClose={() => setTriggerTarget(null)}
          onSuccess={handleExecutionStarted}
          environments={environments}
        />
      )}
    </div>
  );
}
