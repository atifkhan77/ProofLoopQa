import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Globe, KeyRound, Loader2, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { updateEnvironment, type Environment } from '@/lib/api/environments';
import { getApiErrorMessage } from '@/lib/api-error';
import EnvironmentVariables from './EnvironmentVariables';
import { fieldClass } from './styles';

interface EnvironmentCardProps {
  environment: Environment;
  isExpanded: boolean;
  onToggle: () => void;
  onUpdated: (environment: Environment) => void;
  /** Omitted for roles that cannot delete environments. */
  onDelete?: () => void;
}

export default function EnvironmentCard({ environment, isExpanded, onToggle, onUpdated, onDelete }: EnvironmentCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const Chevron = isExpanded ? ChevronDown : ChevronRight;

  return (
    <li className="overflow-hidden rounded-lg border border-border bg-background transition-colors">
      {isEditing ? (
        <EditEnvironmentForm environment={environment} onSaved={onUpdated} onClose={() => setIsEditing(false)} />
      ) : (
        <div className="flex items-center gap-1 pr-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isExpanded}
            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 p-3 text-left hover:bg-sidebar-accent/20"
          >
            <span className="flex min-w-0 items-center space-x-3">
              <Globe className="h-5 w-5 shrink-0 text-sidebar-foreground" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-foreground">{environment.name}</span>
                {environment.baseUrl && (
                  <span className="block truncate font-mono text-xs text-sidebar-foreground">{environment.baseUrl}</span>
                )}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-sidebar-foreground">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Variables Vault
              <Chevron className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Edit ${environment.name}`} onClick={() => setIsEditing(true)}>
            <Pencil aria-hidden="true" />
          </Button>
          {onDelete && (
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Delete ${environment.name}`} onClick={onDelete}>
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
      {isExpanded && <EnvironmentVariables environmentId={environment.id} />}
    </li>
  );
}

interface EditEnvironmentFormProps {
  environment: Environment;
  onSaved: (environment: Environment) => void;
  onClose: () => void;
}

function EditEnvironmentForm({ environment, onSaved, onClose }: EditEnvironmentFormProps) {
  const [name, setName] = useState(environment.name);
  const [baseUrl, setBaseUrl] = useState(environment.baseUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await updateEnvironment(environment.id, { name, baseUrl }));
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the environment'));
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={save} aria-label={`Edit ${environment.name}`} className="space-y-3 p-3" noValidate>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`edit-env-name-${environment.id}`} className="block text-xs font-medium text-foreground">Name</label>
          <input id={`edit-env-name-${environment.id}`} value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} autoComplete="off" autoFocus />
        </div>
        <div>
          <label htmlFor={`edit-env-url-${environment.id}`} className="block text-xs font-medium text-foreground">Base URL</label>
          <input id={`edit-env-url-${environment.id}`} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={fieldClass} autoComplete="off" />
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" size="sm" disabled={isSaving}>
          {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Save environment
        </Button>
      </div>
    </form>
  );
}
