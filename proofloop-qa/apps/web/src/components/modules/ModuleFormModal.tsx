import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import { ErrorAlert, ModalShell } from '@/components/requirements/ModalShell';
import { inputClass } from '@/components/requirements/styles';
import { getApiErrorMessage } from '@/lib/api-error';

// Mirrors createModuleSchema (project.validation.ts) and updateModuleSchema (requirement.validation.ts).
const moduleSchema = z.object({
  name: z.string().trim().min(1, 'Module name is required').max(200, 'Module name must be at most 200 characters'),
  description: z.string().trim().max(2000, 'Description must be at most 2000 characters').optional(),
});

export type ModuleForm = z.infer<typeof moduleSchema>;

interface ModuleFormModalProps {
  isOpen: boolean;
  title: string;
  submitLabel: string;
  /** Shown when the API gives no message. */
  fallbackError: string;
  defaultValues?: ModuleForm;
  onSubmit: (data: ModuleForm) => Promise<void>;
  onClose: () => void;
}

/** Shared by CreateModuleModal and EditModuleModal. Stays open with the message when saving fails. */
export default function ModuleFormModal({ isOpen, title, onClose, ...form }: ModuleFormModalProps) {
  return (
    <ModalShell isOpen={isOpen} title={title} onClose={onClose} width="max-w-md">
      <ModuleFormFields {...form} onClose={onClose} />
    </ModalShell>
  );
}

function ModuleFormFields({ submitLabel, fallbackError, defaultValues, onSubmit, onClose }: Omit<ModuleFormModalProps, 'isOpen' | 'title'>) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ModuleForm>({ resolver: zodResolver(moduleSchema), defaultValues });

  const submit = async (data: ModuleForm) => {
    try {
      setServerError(null);
      await onSubmit(data);
      onClose();
    } catch (error) {
      // 409 duplicate name → "A module with this name already exists in this project"
      setServerError(getApiErrorMessage(error, fallbackError));
    }
  };

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
      {serverError && <ErrorAlert message={serverError} />}
      <div>
        <label htmlFor="module-name" className="block text-sm font-medium text-foreground">Module Name</label>
        <input id="module-name" {...register('name')} aria-invalid={!!errors.name} className={inputClass} autoComplete="off" autoFocus />
        {errors.name && <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>}
      </div>
      <div>
        <label htmlFor="module-description" className="block text-sm font-medium text-foreground">Description (Optional)</label>
        <textarea id="module-description" {...register('description')} rows={3} className={`${inputClass} resize-none`} />
        {errors.description && <p className="mt-1 text-xs text-red-500">{errors.description.message}</p>}
      </div>
      <div className="flex justify-end space-x-3 pt-2">
        <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent">
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
