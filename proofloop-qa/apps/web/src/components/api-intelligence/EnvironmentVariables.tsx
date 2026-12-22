import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Loader2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  createEnvironmentVariable,
  deleteEnvironmentVariable,
  getEnvironmentVariables,
  updateEnvironmentVariable,
  type EnvironmentVariable,
} from '@/lib/api/environments';
import { getApiErrorMessage } from '@/lib/api-error';

const inputClass =
  'mt-0.5 block w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';
const labelClass = 'block text-[11px] font-medium text-sidebar-foreground';

const byKey = (a: EnvironmentVariable, b: EnvironmentVariable) => a.key.localeCompare(b.key);

/** Variables of one environment: add, rotate, delete. Secret values are write-only. */
export default function EnvironmentVariables({ environmentId }: { environmentId: string }) {
  const [variables, setVariables] = useState<EnvironmentVariable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<EnvironmentVariable | null>(null);

  useEffect(() => {
    let cancelled = false;
    getEnvironmentVariables(environmentId)
      .then((loaded) => !cancelled && setVariables(loaded))
      .catch((err: unknown) => {
        if (cancelled) return;
        setVariables([]);
        setError(getApiErrorMessage(err, 'Failed to load variables'));
      });
    return () => {
      cancelled = true;
    };
  }, [environmentId]);

  const put = (saved: EnvironmentVariable) =>
    setVariables((prev) => [...(prev ?? []).filter((v) => v.id !== saved.id), saved].sort(byKey));

  return (
    <div className="space-y-4 border-t border-border bg-sidebar/50 p-4">
      {error && (
        <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-2 text-xs text-red-500" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <AddVariableForm environmentId={environmentId} onAdded={put} onError={setError} />
      <div>
        <p className="mb-2 text-xs font-medium text-sidebar-foreground">Variables in this Environment</p>
        {variables === null ? (
          <div className="flex h-16 items-center justify-center" role="status" aria-label="Loading variables">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          </div>
        ) : variables.length === 0 ? (
          <p className="py-2 text-xs italic text-sidebar-foreground">No variables stored in this environment yet.</p>
        ) : (
          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {variables.map((v) =>
              v.id === editingId ? (
                <EditVariableForm key={v.id} variable={v} onSaved={put} onClose={() => setEditingId(null)} />
              ) : (
                <VariableRow key={v.id} variable={v} onEdit={() => setEditingId(v.id)} onDelete={() => setDeleting(v)} />
              ),
            )}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete variable ${deleting?.key ?? ''}?`}
        description="Requests that refer to it can no longer run in this environment."
        onConfirm={async () => {
          if (!deleting) return;
          await deleteEnvironmentVariable(environmentId, deleting.id);
          setVariables((prev) => (prev ?? []).filter((v) => v.id !== deleting.id));
        }}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

function VariableRow({ variable: v, onEdit, onDelete }: { variable: EnvironmentVariable; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded border border-border/50 bg-background px-3 py-2 text-xs">
      <div className="flex min-w-0 items-center space-x-2">
        <span className="truncate font-mono font-semibold text-foreground">{v.key}</span>
        <span className="text-sidebar-foreground">=</span>
        <span className="truncate font-mono text-sidebar-foreground">{v.value}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {v.isSecret && (
          <span className="inline-flex items-center rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
            <Lock className="mr-1 h-2.5 w-2.5" aria-hidden="true" /> Secret
          </span>
        )}
        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Edit ${v.key}`} onClick={onEdit}>
          <Pencil aria-hidden="true" />
        </Button>
        <Button type="button" size="icon-xs" variant="ghost" aria-label={`Delete ${v.key}`} onClick={onDelete}>
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

interface EditVariableFormProps {
  variable: EnvironmentVariable;
  onSaved: (variable: EnvironmentVariable) => void;
  onClose: () => void;
}

function EditVariableForm({ variable, onSaved, onClose }: EditVariableFormProps) {
  const [value, setValue] = useState(variable.isSecret ? '' : variable.value);
  const [isSecret, setIsSecret] = useState(variable.isSecret);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await updateEnvironmentVariable(variable.environmentId, variable.id, { ...(value ? { value } : {}), isSecret }));
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the variable'));
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={save} aria-label={`Edit ${variable.key}`} className="space-y-2 rounded border border-primary/50 bg-background p-3 text-xs" noValidate>
      <label htmlFor={`new-value-${variable.id}`} className={labelClass}>
        New value for <span className="font-mono">{variable.key}</span>
      </label>
      <input
        id={`new-value-${variable.id}`}
        type={isSecret ? 'password' : 'text'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={variable.isSecret ? 'Leave empty to keep the current value' : undefined}
        className={inputClass}
        autoComplete="new-password"
        autoFocus
      />
      {error && <p role="alert" className="text-red-500">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sidebar-foreground">
          <input type="checkbox" checked={isSecret} onChange={(e) => setIsSecret(e.target.checked)} className="h-4 w-4" />
          Keep secret
        </label>
        <div className="flex gap-2">
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="xs" disabled={isSaving || (!variable.isSecret && !value)}>Save value</Button>
        </div>
      </div>
    </form>
  );
}

interface AddVariableFormProps {
  environmentId: string;
  onAdded: (variable: EnvironmentVariable) => void;
  onError: (message: string | null) => void;
}

function AddVariableForm({ environmentId, onAdded, onError }: AddVariableFormProps) {
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [isSecret, setIsSecret] = useState(false);
  const [isAdding, setIsAdding] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!key.trim() || !value) return;
    setIsAdding(true);
    onError(null);
    try {
      onAdded(await createEnvironmentVariable(environmentId, { key: key.trim(), value, isSecret }));
      setKey('');
      setValue('');
      setIsSecret(false);
    } catch (err) {
      onError(getApiErrorMessage(err, 'Failed to add variable'));
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <form onSubmit={add} className="space-y-3 rounded-md border border-border/60 bg-background/50 p-3">
      <p className="text-xs font-semibold text-foreground">Add Environment Variable</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`var-key-${environmentId}`} className={labelClass}>Variable Key</label>
          <input
            id={`var-key-${environmentId}`}
            placeholder="e.g. API_TOKEN"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className={`${inputClass} font-mono`}
            autoComplete="off"
            required
          />
        </div>
        <div>
          <label htmlFor={`var-val-${environmentId}`} className={labelClass}>Variable Value</label>
          <input
            id={`var-val-${environmentId}`}
            placeholder="Value / Secret"
            type={isSecret ? 'password' : 'text'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={inputClass}
            autoComplete="new-password"
            required
          />
        </div>
      </div>
      <div className="flex items-center justify-between pt-1">
        <label className="flex cursor-pointer items-center space-x-2 text-xs text-sidebar-foreground">
          <input
            type="checkbox"
            checked={isSecret}
            onChange={(e) => setIsSecret(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
          />
          <span>Secret (masked in API responses)</span>
        </label>
        <Button type="submit" size="xs" disabled={isAdding || !key.trim() || !value}>
          {isAdding ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} Add Variable
        </Button>
      </div>
    </form>
  );
}
