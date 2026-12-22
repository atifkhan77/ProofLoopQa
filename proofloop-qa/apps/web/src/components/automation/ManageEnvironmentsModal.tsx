import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X, Loader2, AlertCircle, Plus } from 'lucide-react';
import { createEnvironment, deleteEnvironment, type Environment } from '@/lib/api/environments';
import { getApiErrorMessage } from '@/lib/api-error';
import { safeUrlSchema } from '@/lib/safe-url';
import { canDeleteEnvironment } from '@/lib/permissions';
import { useAuth } from '@/contexts/auth-context';
import EnvironmentCard from '@/components/api-intelligence/EnvironmentCard';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

// Mirrors apps/api/src/validations/environment.validation.ts.
const envSchema = z.object({
  name: z.string().trim().toUpperCase().min(1, 'Environment name is required'),
  baseUrl: safeUrlSchema.optional(),
});

type EnvForm = z.infer<typeof envSchema>;

interface ManageEnvironmentsModalProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  /** Environments are loaded by the page (the Run dialog needs them too). */
  environments: Environment[];
  onEnvironmentCreated: (env: Environment) => void;
  /** Without these two the dialog still shows the change, but the page keeps its old list until it reloads. */
  onEnvironmentUpdated?: (env: Environment) => void;
  onEnvironmentDeleted?: (environmentId: string) => void;
}

const inputClass =
  'block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

export default function ManageEnvironmentsModal({
  projectId,
  isOpen,
  onClose,
  environments,
  onEnvironmentCreated,
  onEnvironmentUpdated,
  onEnvironmentDeleted,
}: ManageEnvironmentsModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [expandedEnvId, setExpandedEnvId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Environment | null>(null);
  // Edits and deletions made here, applied on top of the list owned by the page (null = deleted).
  const [changes, setChanges] = useState<Record<string, Environment | null>>({});
  const { user } = useAuth();
  const allowDelete = canDeleteEnvironment(user?.role);
  const shown = environments
    .map((env) => (env.id in changes ? changes[env.id] : env))
    .filter((env) => env !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EnvForm>({ resolver: zodResolver(envSchema) });

  const close = () => {
    reset();
    setServerError(null);
    setExpandedEnvId(null);
    onClose();
  };

  // Close on Escape.
  useEffect(() => {
    if (!isOpen) return;
    // defaultPrevented: the confirmation dialog on top has already handled this Escape.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!isOpen) return null;

  const applyUpdate = (env: Environment) => {
    setChanges((prev) => ({ ...prev, [env.id]: env }));
    onEnvironmentUpdated?.(env);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    await deleteEnvironment(deleting.id);
    setChanges((prev) => ({ ...prev, [deleting.id]: null }));
    onEnvironmentDeleted?.(deleting.id);
  };

  const onSubmit = async (data: EnvForm) => {
    try {
      setServerError(null);
      const newEnv = await createEnvironment(projectId, data);
      onEnvironmentCreated(newEnv);
      reset(); // stay open so several environments can be added
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Failed to create environment'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="env-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl border border-border bg-sidebar p-6 shadow-lg"
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 id="env-modal-title" className="text-xl font-semibold text-foreground">Manage Environments</h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="rounded-full p-1 text-sidebar-foreground hover:bg-sidebar-accent"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {serverError && (
          <div className="mb-4 flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500" role="alert">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span className="text-sm font-medium">{serverError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mb-6 shrink-0 space-y-4 border-b border-border pb-6" noValidate>
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="env-name" className="block text-sm font-medium text-foreground">Environment Name</label>
              <input
                id="env-name"
                placeholder="e.g., STAGING"
                {...register('name')}
                aria-invalid={!!errors.name}
                className={`mt-1 ${inputClass}`}
                autoComplete="off"
                autoFocus
              />
              {errors.name && <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>}
            </div>
            <div>
              <label htmlFor="env-url" className="block text-sm font-medium text-foreground">Base URL (Optional)</label>
              <div className="mt-1 flex space-x-2">
                <input
                  id="env-url"
                  placeholder="https://staging.example.com"
                  {...register('baseUrl')}
                  aria-invalid={!!errors.baseUrl}
                  className={inputClass}
                  autoComplete="off"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  aria-label="Add environment"
                  className="flex shrink-0 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {errors.baseUrl && <p className="mt-1 text-xs text-red-500">{errors.baseUrl.message}</p>}
            </div>
          </div>
        </form>

        <div className="min-h-[220px] flex-1 overflow-y-auto">
          <h3 className="mb-3 text-sm font-semibold text-foreground">Configured Environments</h3>
          {shown.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-sidebar-accent/30 py-8 text-center text-sm text-sidebar-foreground">
              No environments configured for this project.
            </div>
          ) : (
            <ul className="space-y-3" aria-label="Configured environments">
              {shown.map((env) => (
                <EnvironmentCard
                  key={env.id}
                  environment={env}
                  isExpanded={expandedEnvId === env.id}
                  onToggle={() => setExpandedEnvId((prev) => (prev === env.id ? null : env.id))}
                  onUpdated={applyUpdate}
                  onDelete={allowDelete ? () => setDeleting(env) : undefined}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete environment ${deleting?.name ?? ''}?`}
        description="This also deletes its variables, database connection and database checks. Past runs stay, without the environment."
        onConfirm={confirmDelete}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
