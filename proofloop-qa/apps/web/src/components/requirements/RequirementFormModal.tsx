import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { createRequirement, updateRequirement, type Requirement, type RequirementDetail } from '@/lib/api/requirements';
import { getApiErrorMessage } from '@/lib/api-error';
import { ErrorAlert, ModalShell } from './ModalShell';
import { inputClass } from './styles';

// Mirrors apps/api/src/validations/requirement.validation.ts.
const requirementSchema = z.object({
  reqId: z.string().trim().toUpperCase().min(1, 'Requirement ID is required').max(50, 'Requirement ID must be at most 50 characters'),
  title: z.string().trim().min(1, 'Title is required').max(300, 'Title must be at most 300 characters'),
  description: z.string().trim().min(1, 'Description is required').max(10_000, 'Description must be at most 10000 characters'),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  businessCriticality: z.enum(['CRITICAL', 'HIGH', 'MODERATE', 'LOW']),
  acceptanceCriteria: z.array(
    z.object({
      id: z.string().optional(),
      description: z.string().trim().min(1, 'Enter the criterion or remove it').max(1000, 'Acceptance criterion must be at most 1000 characters'),
    }),
  ),
});

type RequirementForm = z.infer<typeof requirementSchema>;

interface RequirementFormModalProps {
  isOpen: boolean;
  /** Where a new requirement is created. */
  moduleId: string;
  /** Given: edit this requirement. Absent: create a new one. */
  requirement?: RequirementDetail;
  onClose: () => void;
  onSaved: (requirement: Requirement) => void;
}

export default function RequirementFormModal({ isOpen, onClose, ...form }: RequirementFormModalProps) {
  const title = form.requirement ? `Edit Requirement: ${form.requirement.reqId}` : 'Create New Requirement';
  return (
    <ModalShell isOpen={isOpen} title={title} onClose={onClose}>
      <RequirementFormFields {...form} onClose={onClose} />
    </ModalShell>
  );
}

function defaultsFor(requirement?: RequirementDetail): RequirementForm {
  return {
    reqId: requirement?.reqId ?? '',
    title: requirement?.title ?? '',
    description: requirement?.description ?? '',
    priority: requirement?.priority ?? 'MEDIUM',
    businessCriticality: requirement?.businessCriticality ?? 'MODERATE',
    acceptanceCriteria: requirement?.acceptanceCriteria.map(({ id, description }) => ({ id, description })) ?? [],
  };
}

function RequirementFormFields({ moduleId, requirement, onClose, onSaved }: Omit<RequirementFormModalProps, 'isOpen'>) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RequirementForm>({ resolver: zodResolver(requirementSchema), defaultValues: defaultsFor(requirement) });
  // keyName: the default 'id' would overwrite the criterion's own id.
  const criteria = useFieldArray({ control, name: 'acceptanceCriteria', keyName: 'key' });

  const onSubmit = async ({ reqId, ...data }: RequirementForm) => {
    try {
      setServerError(null);
      onSaved(requirement ? await updateRequirement(requirement.id, data) : await createRequirement(moduleId, { reqId, ...data }));
      onClose();
    } catch (error) {
      // 409 → "A requirement with this ID already exists in this project"
      setServerError(getApiErrorMessage(error, `Failed to ${requirement ? 'update' : 'create'} requirement`));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {serverError && <ErrorAlert message={serverError} />}
      {requirement?.status === 'APPROVED' && (
        <p className="rounded-md border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-foreground">
          This requirement is approved. Changing its title, description or acceptance criteria returns it to Draft.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="req-id" className="block text-sm font-medium text-foreground">Requirement ID</label>
          <input
            id="req-id"
            placeholder="e.g., REQ-001"
            {...register('reqId')}
            readOnly={!!requirement}
            aria-invalid={!!errors.reqId}
            className={`${inputClass} read-only:opacity-60`}
            autoComplete="off"
            autoFocus={!requirement}
          />
          {errors.reqId && <p className="mt-1 text-xs text-red-500">{errors.reqId.message}</p>}
        </div>
        <div>
          <label htmlFor="req-title" className="block text-sm font-medium text-foreground">Title</label>
          <input id="req-title" placeholder="Brief summary" {...register('title')} aria-invalid={!!errors.title} className={inputClass} autoComplete="off" autoFocus={!!requirement} />
          {errors.title && <p className="mt-1 text-xs text-red-500">{errors.title.message}</p>}
        </div>
      </div>

      <div>
        <label htmlFor="req-description" className="block text-sm font-medium text-foreground">Detailed Description</label>
        <textarea id="req-description" {...register('description')} aria-invalid={!!errors.description} rows={4} className={`${inputClass} resize-y`} />
        {errors.description && <p className="mt-1 text-xs text-red-500">{errors.description.message}</p>}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="req-priority" className="block text-sm font-medium text-foreground">Priority</label>
          <select id="req-priority" {...register('priority')} className={inputClass}>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </div>
        <div>
          <label htmlFor="req-criticality" className="block text-sm font-medium text-foreground">Business Criticality</label>
          <select id="req-criticality" {...register('businessCriticality')} className={inputClass}>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MODERATE">Moderate</option>
            <option value="LOW">Low</option>
          </select>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">Acceptance Criteria</legend>
        {criteria.fields.length === 0 && <p className="text-xs text-sidebar-foreground">None yet. Add conditions that a tester can check as pass or fail.</p>}
        {criteria.fields.map((field, index) => {
          const error = errors.acceptanceCriteria?.[index]?.description;
          return (
            <div key={field.key}>
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Acceptance criterion ${index + 1}`}
                  {...register(`acceptanceCriteria.${index}.description`)}
                  aria-invalid={!!error}
                  className={inputClass}
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => criteria.remove(index)}
                  aria-label={`Remove criterion ${index + 1}`}
                  className="mt-1 rounded-md p-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {error && <p className="mt-1 text-xs text-red-500">{error.message}</p>}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => criteria.append({ description: '' })}
          disabled={criteria.fields.length >= 50}
          className="inline-flex items-center text-sm font-medium text-primary hover:text-primary/80 disabled:opacity-50"
        >
          <Plus className="mr-1 h-4 w-4" aria-hidden="true" /> Add criterion
        </button>
      </fieldset>

      <div className="flex justify-end space-x-3 pt-4">
        <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent">
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {requirement ? 'Save Changes' : 'Create Requirement'}
        </button>
      </div>
    </form>
  );
}
