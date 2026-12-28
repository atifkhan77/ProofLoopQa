import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import JiraCard from '@/components/integrations/JiraCard';
import JiraSyncPanel from '@/components/integrations/JiraSyncPanel';
import Notice from '@/components/integrations/Notice';
import SlackCard from '@/components/integrations/SlackCard';
import { useAuth } from '@/contexts/auth-context';
import { getProjectIntegrations, type Integration } from '@/lib/api/integrations';
import { getProject, type Project } from '@/lib/api/projects';
import { getApiErrorMessage } from '@/lib/api-error';
import { canManageDefects, canManageIntegrations } from '@/lib/permissions';

interface Loaded {
  project: Project;
  slack: Integration | null;
  jira: Integration | null;
}

async function loadSettings(projectId: string): Promise<Loaded> {
  const [project, integrations] = await Promise.all([getProject(projectId), getProjectIntegrations(projectId)]);
  const find = (type: Integration['type']) => integrations.find((integration) => integration.type === type) ?? null;
  return { project, slack: find('SLACK'), jira: find('JIRA') };
}

function ProjectIntegrations({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canManage = canManageIntegrations(user?.role);

  useEffect(() => {
    let isCurrent = true;
    loadSettings(projectId).then(
      (result) => isCurrent && setLoaded(result),
      (err: unknown) => isCurrent && setError(getApiErrorMessage(err, 'Failed to load integrations')),
    );
    return () => {
      isCurrent = false;
    };
  }, [projectId]);

  const update = (kind: 'slack' | 'jira') => (integration: Integration | null) =>
    setLoaded((current) => current && { ...current, [kind]: integration });

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-5">
        <Link to={`/projects/${projectId}`} className="mb-3 inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {loaded?.project.name ?? 'Project'}
        </Link>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Integrations Engine</h1>
        <p className="mt-1 text-sm text-sidebar-foreground">Send alerts to Slack and keep defects and Jira issues in step.</p>
      </div>

      {error && <Notice notice={{ success: false, message: error }} />}
      {!loaded && !error && (
        <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading integrations">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      )}
      {loaded && (
        <>
          {!canManage && <p className="text-sm text-sidebar-foreground">Only administrators and QA leads can change these settings.</p>}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SlackCard projectId={projectId} integration={loaded.slack} canManage={canManage} onChange={update('slack')} />
            <JiraCard projectId={projectId} integration={loaded.jira} canManage={canManage} onChange={update('jira')} />
          </div>
          <JiraSyncPanel projectId={projectId} isActive={!!loaded.jira?.enabled} canSync={canManageDefects(user?.role)} />
        </>
      )}
    </div>
  );
}

export default function ProjectIntegrationsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  // The key gives every project its own state: no value of another project can be left in a form.
  return projectId ? <ProjectIntegrations key={projectId} projectId={projectId} /> : null;
}
