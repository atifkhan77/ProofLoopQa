import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/auth-context';
import {
  deleteRequirement,
  getRequirement,
  getRequirementQuality,
  updateRequirementStatus,
  type RequirementDetail,
  type RequirementQuality,
  type RequirementStatus,
} from '@/lib/api/requirements';
import { getApiErrorMessage } from '@/lib/api-error';
import { canCreateRequirement, canLeadRequirements } from '@/lib/permissions';
import AcceptanceCriteriaEditor from './AcceptanceCriteriaEditor';
import { ErrorAlert, ModalShell } from './ModalShell';
import { Pill } from './Pill';
import QualityPanel from './QualityPanel';
import RequirementFormModal from './RequirementFormModal';
import { PRIORITY_BADGE, STATUS_BADGE, STATUS_LABEL } from './styles';

interface RequirementDetailDialogProps {
  /** null = closed. */
  requirementId: string | null;
  onClose: () => void;
  /** Called after every change, including deletion, so that the list behind can reload. */
  onChanged: () => void;
}

export default function RequirementDetailDialog({ requirementId, onClose, onChanged }: RequirementDetailDialogProps) {
  const [title, setTitle] = useState('Requirement');
  return (
    <ModalShell isOpen={requirementId !== null} title={title} onClose={onClose} width="max-w-3xl">
      {requirementId && <DetailContent key={requirementId} requirementId={requirementId} onTitle={setTitle} onClose={onClose} onChanged={onChanged} />}
    </ModalShell>
  );
}

interface DetailContentProps {
  requirementId: string;
  onTitle: (title: string) => void;
  onClose: () => void;
  onChanged: () => void;
}

function DetailContent({ requirementId, onTitle, onClose, onChanged }: DetailContentProps) {
  const { user } = useAuth();
  const [requirement, setRequirement] = useState<RequirementDetail | null>(null);
  const [quality, setQuality] = useState<RequirementQuality | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qualityError, setQualityError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const canEdit = canCreateRequirement(user?.role);
  const canLead = canLeadRequirements(user?.role);

  const load = useCallback(async () => {
    // The analysis is an addition: its failure must not hide the requirement.
    const [detail, report] = await Promise.allSettled([getRequirement(requirementId), getRequirementQuality(requirementId)]);
    if (detail.status === 'fulfilled') {
      setRequirement(detail.value);
      setError(null);
      onTitle(`${detail.value.reqId}: ${detail.value.title}`);
    } else {
      setError(getApiErrorMessage(detail.reason, 'Failed to load the requirement'));
    }
    setQuality(report.status === 'fulfilled' ? report.value : null);
    setQualityError(report.status === 'rejected' ? getApiErrorMessage(report.reason, 'The analysis is not available') : null);
  }, [requirementId, onTitle]);

  useEffect(() => {
    void load();
    return () => onTitle('Requirement');
  }, [load, onTitle]);

  const reload = async () => {
    onChanged();
    await load();
  };

  const changeStatus = async (status: RequirementStatus) => {
    try {
      await updateRequirementStatus(requirementId, status);
      await reload();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to change the status'));
    }
  };

  if (!requirement) {
    if (error) return <ErrorAlert message={error} />;
    return (
      <div className="flex h-40 items-center justify-center" role="status" aria-label="Loading requirement">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && <ErrorAlert message={error} />}
      <Summary requirement={requirement} />
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <StatusActions status={requirement.status} canApprove={canLead} onChange={changeStatus} />
          <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}><Pencil aria-hidden="true" /> Edit</Button>
          {canLead && (
            <Button variant="destructive" size="sm" onClick={() => setIsDeleting(true)}><Trash2 aria-hidden="true" /> Delete</Button>
          )}
        </div>
      )}
      <AcceptanceCriteriaEditor requirement={requirement} canEdit={canEdit} onChanged={reload} />
      <LinkedItems requirement={requirement} />
      <QualityPanel quality={quality} error={qualityError} />

      <RequirementFormModal
        isOpen={isEditing}
        moduleId={requirement.moduleId}
        requirement={requirement}
        onClose={() => setIsEditing(false)}
        onSaved={() => void reload()}
      />
      <ConfirmDialog
        open={isDeleting}
        title={`Delete ${requirement.reqId}`}
        description={describeDeletion(requirement)}
        onConfirm={async () => {
          await deleteRequirement(requirement.id);
          onChanged();
          onClose();
        }}
        onClose={() => setIsDeleting(false)}
      />
    </div>
  );
}

function describeDeletion({ risks, acceptanceCriteria, testCases }: RequirementDetail): string {
  return (
    `This permanently deletes the requirement with its ${risks.length} risk(s) and ${acceptanceCriteria.length} acceptance criteria. ` +
    `Its ${testCases.length} test case(s) are kept but no longer linked to a requirement.`
  );
}

function StatusActions({ status, canApprove, onChange }: { status: RequirementStatus; canApprove: boolean; onChange: (to: RequirementStatus) => Promise<void> }) {
  const [isBusy, setIsBusy] = useState(false);
  const action = (label: string, to: RequirementStatus, variant?: 'outline') => (
    <Button
      size="sm"
      variant={variant}
      disabled={isBusy}
      onClick={async () => {
        setIsBusy(true);
        await onChange(to);
        setIsBusy(false);
      }}
    >
      {label}
    </Button>
  );
  if (status === 'DRAFT') return action('Submit for Review', 'IN_REVIEW');
  return (
    <>
      {status === 'IN_REVIEW' && canApprove && action('Approve', 'APPROVED')}
      {action('Return to Draft', 'DRAFT', 'outline')}
    </>
  );
}

function Summary({ requirement }: { requirement: RequirementDetail }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-sidebar-foreground">
        <Pill tone={STATUS_BADGE[requirement.status]}>{STATUS_LABEL[requirement.status]}</Pill>
        <Pill tone={PRIORITY_BADGE[requirement.priority]}>{requirement.priority} priority</Pill>
        <span>Criticality: {requirement.businessCriticality}</span>
        <span>Module: {requirement.module.name}</span>
      </div>
      <p className="whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]">{requirement.description}</p>
    </div>
  );
}

function LinkedItems({ requirement: { testCases, risks } }: { requirement: RequirementDetail }) {
  return (
    <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
      <section aria-labelledby="linked-tests-heading">
        <h3 id="linked-tests-heading" className="font-semibold text-foreground">Test Cases ({testCases.length})</h3>
        <ul className="mt-1 space-y-1">
          {testCases.map((tc) => (
            <li key={tc.id} className="truncate text-sidebar-foreground">
              <Link to={`/test-cases/${tc.id}`} className="font-semibold text-primary hover:underline">{tc.tcId}</Link> {tc.title}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="linked-risks-heading">
        <h3 id="linked-risks-heading" className="font-semibold text-foreground">Risks ({risks.length})</h3>
        <ul className="mt-1 space-y-1">
          {risks.map((risk) => (
            <li key={risk.id} className="truncate text-sidebar-foreground">[{risk.level}] {risk.title}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
