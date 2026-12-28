import { useState, type FormEvent } from 'react';
import { KeyRound, Loader2, PlugZap, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  testDatabaseConnection,
  updateDatabaseConnection,
  type ConnectionTestResult,
  type DatabaseConnectionInfo,
} from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { inputClass, labelClass, panelClass } from './check-display';
import { Notice } from './Notice';

interface ConnectionCardProps {
  connection: DatabaseConnectionInfo;
  canConfigure: boolean;
  onChanged: () => void;
}

type Message = { tone: 'error' | 'success'; text: string };

const testMessage = ({ ok, serverVersion, error, durationMs }: ConnectionTestResult): Message =>
  ok
    ? { tone: 'success', text: `Connection works: PostgreSQL ${serverVersion}, ${durationMs} ms.` }
    : { tone: 'error', text: `Connection failed: ${error}` };

export default function ConnectionCard({ connection, canConfigure, onChanged }: ConnectionCardProps) {
  const { environmentId, hasConnectionString } = connection;
  const [isEditing, setIsEditing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const perform = async (kind: 'save' | 'test', action: () => Promise<Message>) => {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (error) {
      setMessage({ tone: 'error', text: getApiErrorMessage(error, 'The request failed. Please try again.') });
    } finally {
      setBusy(null);
    }
  };

  const closeForm = () => {
    setIsEditing(false);
    setValue('');
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void perform('save', async () => {
      await updateDatabaseConnection(environmentId, value);
      closeForm();
      onChanged();
      return { tone: 'success', text: 'Connection saved. It is stored encrypted.' };
    });
  };
  const test = () => void perform('test', async () => testMessage(await testDatabaseConnection(environmentId, isEditing ? value : undefined)));
  const remove = async () => {
    await updateDatabaseConnection(environmentId, null);
    setMessage({ tone: 'success', text: 'Connection removed.' });
    onChanged();
  };

  const testButton = (
    <Button type="button" variant="outline" size="sm" onClick={test} disabled={busy !== null || (isEditing && !value.trim())}>
      {busy === 'test' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PlugZap aria-hidden="true" />} Test connection
    </Button>
  );

  return (
    <section aria-label="Target connection" className={`${panelClass} space-y-3`}>
      <h2 className="text-sm font-semibold text-foreground">Target connection</h2>
      {isEditing ? (
        <form onSubmit={save} className="space-y-3">
          <div>
            <label htmlFor="db-connection" className={labelClass}>
              Connection string
            </label>
            <input
              id="db-connection"
              type="password"
              autoComplete="off"
              autoFocus
              placeholder="postgresql://user:password@host:5432/dbname"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              className={`${inputClass} font-mono`}
              aria-describedby="db-connection-hint"
            />
            <p id="db-connection-hint" className="mt-1 text-xs text-muted-foreground">
              Use a database user that may only read. The host must be publicly reachable.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={closeForm}>
              Cancel
            </Button>
            {testButton}
            <Button type="submit" size="sm" disabled={busy !== null || !value.trim()}>
              {busy === 'save' && <Loader2 className="animate-spin" aria-hidden="true" />} Save connection
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="flex items-start gap-2 text-sm text-sidebar-foreground">
            <ShieldCheck className={`mt-0.5 h-4 w-4 shrink-0 ${hasConnectionString ? 'text-emerald-500' : 'text-muted-foreground'}`} aria-hidden="true" />
            {hasConnectionString
              ? 'Target PostgreSQL connection configured'
              : 'No target database configured: queries are disabled until an admin or QA lead adds one'}
          </p>
          {canConfigure && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
                <KeyRound aria-hidden="true" /> {hasConnectionString ? 'Replace connection' : 'Configure connection'}
              </Button>
              {hasConnectionString && testButton}
              {hasConnectionString && (
                <Button variant="outline" size="sm" onClick={() => setIsRemoving(true)}>
                  <Trash2 aria-hidden="true" /> Remove connection
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <ConfirmDialog
        open={isRemoving}
        title="Remove connection?"
        description="Queries and checks of this environment stop working until a new connection is saved. Saved checks and their history stay."
        confirmLabel="Remove"
        onConfirm={remove}
        onClose={() => setIsRemoving(false)}
      />
    </section>
  );
}
