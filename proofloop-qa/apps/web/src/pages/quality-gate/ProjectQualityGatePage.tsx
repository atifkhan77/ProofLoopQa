import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Loader2, RotateCcw, Save, Sliders } from 'lucide-react';
import CiUsage from '@/components/quality-gate/CiUsage';
import EvaluationDetailDialog from '@/components/quality-gate/EvaluationDetailDialog';
import EvaluationHistory from '@/components/quality-gate/EvaluationHistory';
import GateConfigDialog from '@/components/quality-gate/GateConfigDialog';
import GateCriteria from '@/components/quality-gate/GateCriteria';
import GateVerdict from '@/components/quality-gate/GateVerdict';
import SaveEvaluationDialog from '@/components/quality-gate/SaveEvaluationDialog';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProject } from '@/lib/api/projects';
import { getQualityGateEvaluation, type GateNotification } from '@/lib/api/quality-gate';
import { canConfigureQualityGate, canSaveGateEvaluation } from '@/lib/permissions';

const slackMessage = ({ sent, error }: GateNotification) =>
  sent ? 'The verdict was posted to Slack.' : `The evaluation was saved, but Slack was not notified: ${error}`;

export default function ProjectQualityGatePage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const [version, setVersion] = useState(0);
  const [openDialog, setOpenDialog] = useState<'config' | 'save' | null>(null);
  const [openEvaluationId, setOpenEvaluationId] = useState<string | null>(null);
  const [lastSavedId, setLastSavedId] = useState('');
  const [notification, setNotification] = useState<GateNotification | null>(null);
  const load = useCallback(() => Promise.all([getProject(projectId), getQualityGateEvaluation(projectId)]), [projectId]);
  const { data, error, isLoading } = useLoad(load, version);
  const refresh = () => setVersion((current) => current + 1);

  if (error) {
    return (
      <div className="space-y-4">
        <BackLink to={`/projects/${projectId}`} label="Project" />
        <ErrorAlert message={getApiErrorMessage(error, 'Failed to evaluate quality gate')} />
        <Button variant="outline" onClick={refresh} disabled={isLoading}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading quality gate">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const [project, evaluation] = data;
  const closeDialog = () => setOpenDialog(null);

  return (
    <div className="space-y-8">
      <div>
        <BackLink to={`/projects/${project.id}`} label={project.name} />
        <div className="mt-3 flex flex-col gap-3 border-b border-border pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Release Quality Gate</h1>
            <p className="mt-1 text-sm text-sidebar-foreground">
              Go / No-Go decision based on test results, requirement coverage, critical risks and active defects.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canConfigureQualityGate(user?.role) && (
              <Button variant="outline" onClick={() => setOpenDialog('config')}>
                <Sliders aria-hidden="true" /> Configure Gate
              </Button>
            )}
            <Button variant="outline" onClick={refresh} disabled={isLoading}>
              <RotateCcw className={isLoading ? 'animate-spin' : ''} aria-hidden="true" /> Re-evaluate
            </Button>
            {canSaveGateEvaluation(user?.role) && (
              <Button onClick={() => setOpenDialog('save')}>
                <Save aria-hidden="true" /> Save Evaluation
              </Button>
            )}
          </div>
        </div>
      </div>

      {notification && (
        <p
          role="status"
          className={`rounded-md border p-3 text-sm text-foreground ${notification.sent ? 'border-green-500/30 bg-green-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}
        >
          {slackMessage(notification)}
        </p>
      )}

      <GateVerdict evaluation={evaluation} />
      <GateCriteria evaluation={evaluation} />
      <EvaluationHistory key={`${project.id}-${lastSavedId}`} projectId={project.id} onOpen={setOpenEvaluationId} />
      <CiUsage projectId={project.id} />

      {openDialog === 'config' && (
        <GateConfigDialog
          projectId={project.id}
          config={evaluation.config}
          onClose={closeDialog}
          onSaved={() => {
            closeDialog();
            refresh();
          }}
        />
      )}
      {openDialog === 'save' && (
        <SaveEvaluationDialog
          projectId={project.id}
          onClose={closeDialog}
          onSaved={(evaluationId, result) => {
            closeDialog();
            setLastSavedId(evaluationId);
            setNotification(result ?? null);
            refresh();
          }}
        />
      )}
      {openEvaluationId && (
        <EvaluationDetailDialog projectId={project.id} evaluationId={openEvaluationId} onClose={() => setOpenEvaluationId(null)} />
      )}
    </div>
  );
}

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
      <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {label}
    </Link>
  );
}
