import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { InputField } from '@/components/risks/FormField';
import RiskDialog from '@/components/risks/RiskDialog';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { saveEvaluation, type GateNotification } from '@/lib/api/quality-gate';

interface SaveEvaluationDialogProps {
  projectId: string;
  onClose: () => void;
  onSaved: (evaluationId: string, notification?: GateNotification) => void;
}

export default function SaveEvaluationDialog({ projectId, onClose, onSaved }: SaveEvaluationDialogProps) {
  const [releaseName, setReleaseName] = useState('');
  const [notify, setNotify] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const saved = await saveEvaluation(projectId, { releaseName: releaseName.trim() || undefined, notify });
      onSaved(saved.id, saved.notification);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the evaluation'));
      setIsSaving(false);
    }
  };

  return (
    <RiskDialog title="Save Evaluation" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <p className="text-sm text-sidebar-foreground">
          Evaluates the gate now and keeps the verdict, metrics and thresholds. A saved evaluation cannot be changed.
        </p>
        {error && <ErrorAlert message={error} />}
        <InputField
          id="gate-release"
          label="Release name (optional)"
          placeholder="e.g. 2.4.0"
          maxLength={100}
          value={releaseName}
          onChange={(event) => setReleaseName(event.target.value)}
        />
        <label className="flex items-center gap-3 text-sm text-foreground">
          <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} className="h-4 w-4 rounded border-border" />
          Post the verdict to Slack
        </label>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Evaluate and Save
          </Button>
        </div>
      </form>
    </RiskDialog>
  );
}
