import { useState, type FormEvent } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import {
  addAcceptanceCriterion,
  deleteAcceptanceCriterion,
  updateAcceptanceCriterion,
  type AcceptanceCriterion,
  type RequirementDetail,
} from '@/lib/api/requirements';
import { getApiErrorMessage } from '@/lib/api-error';
import { ErrorAlert } from './ModalShell';
import { inputClass } from './styles';

interface AcceptanceCriteriaEditorProps {
  requirement: RequirementDetail;
  canEdit: boolean;
  /** Reloads the requirement: a change can also reset its status. */
  onChanged: () => Promise<void>;
}

export default function AcceptanceCriteriaEditor({ requirement, canEdit, onChanged }: AcceptanceCriteriaEditorProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<AcceptanceCriterion | null>(null);
  const criteria = requirement.acceptanceCriteria;

  const saveEdit = async (criterionId: string, text: string) => {
    await updateAcceptanceCriterion(requirement.id, criterionId, text);
    setEditingId(null);
    await onChanged();
  };

  return (
    <section aria-labelledby="criteria-heading" className="space-y-2">
      <h3 id="criteria-heading" className="text-sm font-semibold text-foreground">Acceptance Criteria ({criteria.length})</h3>
      {criteria.length === 0 && <p className="text-sm text-sidebar-foreground">No acceptance criteria defined.</p>}
      <ol className="space-y-2">
        {criteria.map((item, index) => (
          <li key={item.id} className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
            {editingId === item.id ? (
              <CriterionForm
                label={`Edit criterion ${index + 1}`}
                submitLabel="Save"
                initial={item.description}
                onSubmit={(text) => saveEdit(item.id, text)}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.description}</span>
                {canEdit && (
                  <>
                    <Button variant="ghost" size="icon-xs" aria-label={`Edit criterion ${index + 1}`} onClick={() => setEditingId(item.id)}>
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button variant="ghost" size="icon-xs" aria-label={`Remove criterion ${index + 1}`} onClick={() => setToRemove(item)}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
      {canEdit && (
        <CriterionForm
          // A new key empties the field after each addition.
          key={criteria.length}
          label="New acceptance criterion"
          submitLabel="Add"
          onSubmit={async (text) => {
            await addAcceptanceCriterion(requirement.id, text);
            await onChanged();
          }}
        />
      )}
      <ConfirmDialog
        open={toRemove !== null}
        title="Remove acceptance criterion"
        description={`"${toRemove?.description ?? ''}" is deleted permanently.`}
        confirmLabel="Remove"
        onConfirm={async () => {
          if (toRemove) await deleteAcceptanceCriterion(requirement.id, toRemove.id);
          await onChanged();
        }}
        onClose={() => setToRemove(null)}
      />
    </section>
  );
}

interface CriterionFormProps {
  label: string;
  submitLabel: string;
  initial?: string;
  onSubmit: (text: string) => Promise<void>;
  onCancel?: () => void;
}

function CriterionForm({ label, submitLabel, initial = '', onSubmit, onCancel }: CriterionFormProps) {
  const [text, setText] = useState(initial);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      await onSubmit(text.trim());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the acceptance criterion'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex items-center gap-2">
        <input aria-label={label} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} className={`${inputClass} mt-0`} />
        <Button type="submit" size="sm" disabled={isBusy || !text.trim()}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
      </div>
      {error && <ErrorAlert message={error} />}
    </form>
  );
}
