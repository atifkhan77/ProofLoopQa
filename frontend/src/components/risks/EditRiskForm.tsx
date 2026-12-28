import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { updateRisk, type Risk, type UpdateRiskData } from '@/lib/api/risks';
import { getApiErrorMessage } from '@/lib/api-error';
import ErrorAlert from './ErrorAlert';
import { InputField, ScaleField, SelectField, TextAreaField } from './FormField';
import { NEXT_STATUSES, STATUS_LABEL } from './risk-display';
import { editRiskFormSchema, toNullableNumber, type EditRiskForm as FormValues } from './risk-form';

interface EditRiskFormProps {
  risk: Risk;
  canAccept: boolean;
  onSaved: () => void;
  onCancel: () => void;
}

const STATUS_HINT: Partial<Record<Risk['status'], string>> = {
  MITIGATED: 'Needs a mitigation, residual probability and residual impact.',
  ACCEPTED: 'The risk stays in the totals. Only a lead can change its scores.',
  CLOSED: 'The risk no longer counts towards totals or exposure.',
};

/** Only the fields the user touched, so a colleague's parallel edit of another field survives. */
function changedValues(values: FormValues, dirty: Partial<Record<keyof FormValues, boolean>>): UpdateRiskData {
  return Object.fromEntries(Object.entries(values).filter(([field]) => dirty[field as keyof FormValues]));
}

export default function EditRiskForm({ risk, canAccept, onSaved, onCancel }: EditRiskFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(editRiskFormSchema),
    defaultValues: {
      title: risk.title,
      description: risk.description,
      probability: risk.probability,
      impact: risk.impact,
      mitigation: risk.mitigation ?? '',
      status: risk.status,
      residualProbability: risk.residualProbability,
      residualImpact: risk.residualImpact,
    },
  });
  const statuses = [risk.status, ...NEXT_STATUSES[risk.status].filter((status) => status !== 'ACCEPTED' || canAccept)];
  const hint = STATUS_HINT[watch('status')];

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      await updateRisk(risk.id, changedValues(values, dirtyFields));
      onSaved();
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Failed to save the risk'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate aria-label="Edit risk">
      {serverError && <ErrorAlert message={serverError} />}
      <InputField id="edit-title" label="Risk Title" error={errors.title?.message} {...register('title')} />
      <TextAreaField id="edit-desc" label="Description & Impact" rows={3} error={errors.description?.message} {...register('description')} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ScaleField id="edit-prob" label="Probability (1-5)" error={errors.probability?.message} {...register('probability', { valueAsNumber: true })} />
        <ScaleField id="edit-imp" label="Impact (1-5)" error={errors.impact?.message} {...register('impact', { valueAsNumber: true })} />
      </div>
      <SelectField id="edit-status" label="Status" error={errors.status?.message} {...register('status')}>
        {statuses.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABEL[status]}
          </option>
        ))}
      </SelectField>
      {hint && <p className="text-xs text-sidebar-foreground">{hint}</p>}
      <TextAreaField id="edit-mitigation" label="Mitigation Strategy" rows={2} {...register('mitigation')} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ScaleField
          id="edit-res-prob"
          label="Residual probability (1-5)"
          error={errors.residualProbability?.message}
          {...register('residualProbability', { setValueAs: toNullableNumber })}
        />
        <ScaleField
          id="edit-res-imp"
          label="Residual impact (1-5)"
          error={errors.residualImpact?.message}
          {...register('residualImpact', { setValueAs: toNullableNumber })}
        />
      </div>
      <div className="flex justify-end gap-3 pt-4">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save changes
        </Button>
      </div>
    </form>
  );
}
