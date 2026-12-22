import { useCallback, useState, type ReactNode } from 'react';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { deleteRisk, getRisk, getRiskHistory, type Risk } from '@/lib/api/risks';
import { getApiStatus } from '@/lib/api-error';
import EditRiskForm from './EditRiskForm';
import ErrorAlert from './ErrorAlert';
import LevelBadge from './LevelBadge';
import RiskDialog from './RiskDialog';
import RiskHistory from './RiskHistory';
import { STATUS_LABEL } from './risk-display';
import { useLoad } from './use-load';

interface RiskDetailDialogProps {
  riskId: string;
  canEdit: boolean;
  canAccept: boolean;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-sidebar-foreground">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function RiskFacts({ risk }: { risk: Risk }) {
  return (
    <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Fact label="Status">{STATUS_LABEL[risk.status]}</Fact>
      <Fact label="Requirement">
        {risk.requirement.reqId}: {risk.requirement.title} ({risk.module.name})
      </Fact>
      <Fact label="Inherent score">
        <LevelBadge level={risk.level} /> {risk.riskScore} (P:{risk.probability} × I:{risk.impact})
      </Fact>
      <Fact label={risk.status === 'OPEN' ? 'Residual score (target)' : 'Residual score'}>
        {risk.residualLevel ? (
          <>
            <LevelBadge level={risk.residualLevel} /> {risk.residualScore} (P:{risk.residualProbability} × I:
            {risk.residualImpact})
          </>
        ) : (
          'Not assessed'
        )}
      </Fact>
      <div className="sm:col-span-2">
        <Fact label="Description">{risk.description}</Fact>
      </div>
      <div className="sm:col-span-2">
        <Fact label="Mitigation">{risk.mitigation || 'None recorded'}</Fact>
      </div>
    </dl>
  );
}

export default function RiskDetailDialog({ riskId, canEdit, canAccept, onClose, onChanged, onDeleted }: RiskDetailDialogProps) {
  const [version, setVersion] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const load = useCallback(() => Promise.all([getRisk(riskId), getRiskHistory(riskId)]), [riskId]);
  const { data, error } = useLoad(load, version);
  const [risk, history] = data ?? [];

  const handleSaved = () => {
    setIsEditing(false);
    setVersion((current) => current + 1);
    onChanged();
  };

  return (
    <RiskDialog title={risk?.title ?? 'Risk'} onClose={onClose}>
      {!!error && <ErrorAlert message={getApiStatus(error) === 404 ? 'Risk not found' : 'Failed to load the risk'} />}
      {!risk && !error && (
        <div role="status" aria-label="Loading risk" className="flex h-40 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {risk && isEditing && (
        <EditRiskForm risk={risk} canAccept={canAccept} onSaved={handleSaved} onCancel={() => setIsEditing(false)} />
      )}
      {risk && history && !isEditing && (
        <div className="space-y-6">
          <RiskFacts risk={risk} />
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
                <Pencil aria-hidden="true" /> Edit
              </Button>
              <Button variant="outline" size="sm" onClick={() => setIsDeleting(true)}>
                <Trash2 aria-hidden="true" /> Delete
              </Button>
            </div>
          )}
          <section aria-labelledby="risk-history-title" className="border-t border-border pt-4">
            <h3 id="risk-history-title" className="mb-3 text-sm font-semibold text-foreground">
              History
            </h3>
            <RiskHistory entries={history} />
          </section>
        </div>
      )}
      <ConfirmDialog
        open={isDeleting}
        title="Delete this risk?"
        description={`"${risk?.title ?? ''}" is removed from the register and from all risk totals. To keep it on record, close it instead.`}
        confirmLabel="Delete risk"
        onConfirm={async () => {
          await deleteRisk(riskId);
          onDeleted();
        }}
        onClose={() => setIsDeleting(false)}
      />
    </RiskDialog>
  );
}
