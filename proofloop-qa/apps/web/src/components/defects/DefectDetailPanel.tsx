import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Loader2, Pencil, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/auth-context';
import { deleteDefect, getDefect, updateDefect, type Defect, type DefectStatus } from '@/lib/api/defects';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { canDeleteDefect, canManageDefects } from '@/lib/permissions';
import DefectComments from './DefectComments';
import DefectHistory from './DefectHistory';
import { formatDateTime, fullName, PILL, SEVERITY_LABELS, SEVERITY_STYLES, STATUS_LABELS, STATUS_STYLES } from './defect-format';
import { useReturnFocus } from './use-return-focus';

interface DefectDetailPanelProps {
  projectId: string;
  defectId: string;
  /** Changes when the defect was saved elsewhere (edit dialog): the panel loads it again. */
  savedRevision: number;
  onClose: () => void;
  onEdit: (defect: Defect) => void;
  /** Status changed or defect deleted: the list behind the panel is outdated. */
  onChanged: () => void;
}

function transitionLabel(from: DefectStatus, to: DefectStatus): string {
  if (to === 'CLOSED') return 'Close defect';
  if (to === 'IN_REVIEW') return 'Send to review';
  if (to === 'OPEN') return from === 'CLOSED' ? 'Reopen' : 'Stop progress';
  return from === 'IN_REVIEW' ? 'Return to progress' : 'Start progress';
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-sidebar-foreground">{label}</dt>
      <dd className="break-words text-foreground">{children}</dd>
    </div>
  );
}

function TextBlock({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{text}</p>
    </section>
  );
}

function DefectFacts({ defect }: { defect: Defect }) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <span className={`${PILL} ${SEVERITY_STYLES[defect.severity]}`}>{SEVERITY_LABELS[defect.severity]}</span>
        <span className={`${PILL} ${STATUS_STYLES[defect.status]}`} data-testid="defect-status">{STATUS_LABELS[defect.status]}</span>
      </div>
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <Meta label="Reporter">{fullName(defect.reporter)}</Meta>
        <Meta label="Assignee">{defect.assignee ? fullName(defect.assignee) : 'Unassigned'}</Meta>
        <Meta label="Reported">{formatDateTime(defect.createdAt)}</Meta>
        <Meta label="Last updated">{formatDateTime(defect.updatedAt)}</Meta>
        {defect.closedAt && <Meta label="Closed">{formatDateTime(defect.closedAt)}</Meta>}
        {defect.testCase && <Meta label="Test case">{defect.testCase.tcId} - {defect.testCase.title}</Meta>}
        {defect.jiraTicketId && <Meta label="Jira ticket">{defect.jiraTicketId}</Meta>}
      </dl>
      <TextBlock title="Description" text={defect.description} />
      {defect.stepsToReproduce && <TextBlock title="Steps to reproduce" text={defect.stepsToReproduce} />}
    </>
  );
}

export default function DefectDetailPanel({ projectId, defectId, savedRevision, onClose, onEdit, onChanged }: DefectDetailPanelProps) {
  const { user } = useAuth();
  const returnFocus = useReturnFocus();
  const [defect, setDefect] = useState<Defect | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [revision, setRevision] = useState(0);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const loaded = await getDefect(defectId);
      if (seq !== requestSeq.current) return;
      // The link may carry an ID of another project of the organization.
      if (loaded.projectId !== projectId) {
        setLoadError('Defect not found in this project');
        return;
      }
      setDefect(loaded);
      setLoadError(null);
      setRevision((r) => r + 1);
    } catch (error) {
      if (seq === requestSeq.current) setLoadError(getApiStatus(error) === 404 ? 'Defect not found' : 'Failed to load the defect');
    }
  }, [defectId, projectId]);

  useEffect(() => {
    void load();
  }, [load, savedRevision]);

  const moveTo = async (current: Defect, status: DefectStatus) => {
    setIsMoving(true);
    setActionError(null);
    try {
      await updateDefect(current.id, { status, updatedAt: current.updatedAt });
      onChanged();
    } catch (error) {
      setActionError(
        getApiStatus(error) === 409
          ? 'This defect was changed by someone else. The latest version is shown now.'
          : getApiErrorMessage(error, 'Failed to change the status'),
      );
    }
    await load();
    setIsMoving(false);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          {...returnFocus}
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-xl flex-col border-l border-border bg-sidebar shadow-lg"
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border p-5">
            <Dialog.Title className="min-w-0 break-words text-lg font-semibold text-foreground">
              {defect ? `${defect.bugId}: ${defect.title}` : 'Defect details'}
            </Dialog.Title>
            <Dialog.Close aria-label="Close details" className="rounded-full p-1 text-sidebar-foreground hover:bg-sidebar-accent">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            {loadError && <p role="alert" className="text-sm font-medium text-red-500">{loadError}</p>}
            {!defect && !loadError && <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading defect" />}
            {defect && !loadError && (
              <>
                {canManageDefects(user?.role) && (
                  <div className="flex flex-wrap gap-2">
                    {defect.allowedTransitions.map((status) => (
                      <Button key={status} size="sm" variant="secondary" disabled={isMoving} onClick={() => void moveTo(defect, status)}>
                        {transitionLabel(defect.status, status)}
                      </Button>
                    ))}
                    <Button size="sm" variant="outline" onClick={() => onEdit(defect)}>
                      <Pencil aria-hidden="true" /> Edit
                    </Button>
                    {canDeleteDefect(user?.role) && (
                      <Button size="sm" variant="outline" onClick={() => setIsDeleting(true)}>
                        <Trash2 aria-hidden="true" /> Delete
                      </Button>
                    )}
                  </div>
                )}
                {actionError && <p role="alert" className="text-sm font-medium text-red-500">{actionError}</p>}
                <DefectFacts defect={defect} />
                <DefectComments defectId={defect.id} onChanged={() => setRevision((r) => r + 1)} />
                <DefectHistory defectId={defect.id} revision={revision} />
                <ConfirmDialog
                  open={isDeleting}
                  title={`Delete ${defect.bugId}`}
                  description="This also deletes its comments and removes it from all reports and trends. To keep the record, close the defect instead."
                  onClose={() => setIsDeleting(false)}
                  onConfirm={async () => {
                    await deleteDefect(defect.id);
                    onChanged();
                    onClose();
                  }}
                />
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
