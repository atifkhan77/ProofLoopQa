import { useState } from 'react';
import type { BulkChange } from '@/lib/api/test-cases';
import { getApiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { AUTOMATION_STATUSES, PRIORITIES, optionLabel } from './labels';
import { parseTags } from './test-case-form';

type EditAction = Exclude<BulkChange['action'], 'delete'>;

const ACTIONS: Record<EditAction, string> = {
  setPriority: 'Set priority',
  setAutomationStatus: 'Set automation',
  addTags: 'Add tags',
  removeTags: 'Remove tags',
};
const FIRST_VALUE: Record<EditAction, string> = { setPriority: 'HIGH', setAutomationStatus: 'MANUAL', addTags: '', removeTags: '' };
const controlClass = 'h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground';

function toChange(action: EditAction, value: string): BulkChange {
  if (action === 'setPriority') return { action, priority: value };
  if (action === 'setAutomationStatus') return { action, automationStatus: value };
  return { action, tags: parseTags(value) };
}

interface BulkActionBarProps {
  count: number;
  onApply: (change: BulkChange) => Promise<void>;
  onDelete: () => void;
  onClear: () => void;
}

export default function BulkActionBar({ count, onApply, onDelete, onClear }: BulkActionBarProps) {
  const [action, setAction] = useState<EditAction>('setPriority');
  const [value, setValue] = useState(FIRST_VALUE.setPriority);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = action === 'setPriority' ? PRIORITIES : action === 'setAutomationStatus' ? AUTOMATION_STATUSES : null;

  const apply = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await onApply(toChange(action, value));
    } catch (err) {
      setError(getApiErrorMessage(err, 'The change failed. Nothing was changed.'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form
      aria-label="Bulk actions"
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sidebar p-3"
    >
      <span role="status" className="text-sm font-medium text-foreground">{count} selected</span>
      <select
        aria-label="Bulk action"
        value={action}
        onChange={(event) => {
          const next = event.target.value as EditAction;
          setAction(next);
          setValue(FIRST_VALUE[next]);
        }}
        className={controlClass}
      >
        {Object.entries(ACTIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {options ? (
        <select aria-label="New value" value={value} onChange={(event) => setValue(event.target.value)} className={controlClass}>
          {options.map((option) => <option key={option} value={option}>{optionLabel(option)}</option>)}
        </select>
      ) : (
        <input aria-label="Tags" placeholder="smoke, checkout" value={value} onChange={(event) => setValue(event.target.value)} className={controlClass} />
      )}
      <Button type="submit" size="sm" disabled={isBusy || (!options && !parseTags(value).length)}>Apply</Button>
      <Button type="button" size="sm" variant="destructive" disabled={isBusy} onClick={onDelete}>Delete selected</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClear}>Clear selection</Button>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>
  );
}
