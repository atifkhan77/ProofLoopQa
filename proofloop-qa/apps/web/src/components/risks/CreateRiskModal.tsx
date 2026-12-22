import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createRisk } from '@/lib/api/risks';
import { getApiErrorMessage } from '@/lib/api-error';
import ErrorAlert from './ErrorAlert';
import { InputField, ScaleField, SelectField, TextAreaField } from './FormField';
import RiskDialog from './RiskDialog';
import { createRiskFormSchema, type CreateRiskForm } from './risk-form';

export interface RequirementOption {
  id: string;
  reqId: string;
  title: string;
}

interface CreateRiskModalProps {
  onClose: () => void;
  onCreated: () => void;
  requirements: RequirementOption[];
}

/** Mount it to open it: every opening starts with an empty form. */
export default function CreateRiskModal({ onClose, onCreated, requirements }: CreateRiskModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateRiskForm>({
    resolver: zodResolver(createRiskFormSchema),
    defaultValues: { requirementId: '', title: '', description: '', probability: 3, impact: 3, mitigation: '' },
  });

  const onSubmit = async ({ requirementId, ...data }: CreateRiskForm) => {
    setServerError(null);
    try {
      await createRisk(requirementId, data);
      onCreated();
      onClose();
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Failed to create risk'));
    }
  };

  return (
    <RiskDialog title="Log New Risk" onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && <ErrorAlert message={serverError} />}
        <SelectField id="risk-req" label="Target Requirement" error={errors.requirementId?.message} {...register('requirementId')}>
          <option value="">-- Select a Requirement --</option>
          {requirements.map((req) => (
            <option key={req.id} value={req.id}>
              {req.reqId}: {req.title}
            </option>
          ))}
        </SelectField>
        {requirements.length === 0 && (
          <p className="text-xs text-sidebar-foreground">
            This project has no requirements yet. Add a requirement to a module first.
          </p>
        )}
        <InputField id="risk-title" label="Risk Title" error={errors.title?.message} {...register('title')} />
        <TextAreaField id="risk-desc" label="Description & Impact" rows={3} error={errors.description?.message} {...register('description')} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ScaleField id="risk-prob" label="Probability (1-5)" error={errors.probability?.message} {...register('probability', { valueAsNumber: true })} />
          <ScaleField id="risk-imp" label="Impact (1-5)" error={errors.impact?.message} {...register('impact', { valueAsNumber: true })} />
        </div>
        <TextAreaField id="risk-mitigation" label="Mitigation Strategy (Optional)" rows={2} {...register('mitigation')} />
        <div className="flex justify-end gap-3 pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || requirements.length === 0}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            Log Risk
          </Button>
        </div>
      </form>
    </RiskDialog>
  );
}
