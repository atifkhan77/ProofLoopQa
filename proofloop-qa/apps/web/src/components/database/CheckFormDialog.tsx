import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createDatabaseCheck, updateDatabaseCheck, type CheckInput, type Expectation } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { EXPECTATION_LABEL, inputClass, labelClass, needsExpectedValue } from './check-display';
import FormDialog from './FormDialog';
import { Notice } from './Notice';

interface CheckFormDialogProps {
  environmentId: string;
  /** Set when an existing check is edited. */
  checkId?: string;
  initial: Partial<CheckInput>;
  onSaved: () => void;
  onClose: () => void;
}

export default function CheckFormDialog({ environmentId, checkId, initial, onSaved, onClose }: CheckFormDialogProps) {
  const [name, setName] = useState(initial.name ?? '');
  const [description, setDescription] = useState(initial.description ?? '');
  const [query, setQuery] = useState(initial.query ?? '');
  const [expectation, setExpectation] = useState<Expectation>(initial.expectation ?? 'NO_ROWS');
  const [expected, setExpected] = useState(initial.expected ?? '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    const input = { name, description, query, expectation, expected: needsExpectedValue(expectation) ? expected : null };
    try {
      await (checkId ? updateDatabaseCheck(checkId, input) : createDatabaseCheck(environmentId, input));
      onSaved();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the check'));
      setIsSaving(false);
    }
  };

  return (
    <FormDialog
      title={checkId ? 'Edit check' : 'New check'}
      description="A saved read-only query with the result you expect. For data errors, select the bad rows and expect none."
      onClose={onClose}
    >
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <label htmlFor="check-name" className={labelClass}>
            Name
          </label>
          <input id="check-name" required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="check-description" className={labelClass}>
            Description (optional)
          </label>
          <input
            id="check-description"
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="check-query" className={labelClass}>
            Query
          </label>
          <textarea
            id="check-query"
            required
            rows={7}
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={`${inputClass} resize-y font-mono`}
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="check-expectation" className={labelClass}>
              Expectation
            </label>
            <select
              id="check-expectation"
              value={expectation}
              onChange={(event) => setExpectation(event.target.value as Expectation)}
              className={inputClass}
            >
              {Object.entries(EXPECTATION_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {needsExpectedValue(expectation) && (
            <div>
              <label htmlFor="check-expected" className={labelClass}>
                Expected value
              </label>
              <input
                id="check-expected"
                inputMode={expectation === 'ROW_COUNT_EQUALS' ? 'numeric' : undefined}
                maxLength={1000}
                value={expected}
                onChange={(event) => setExpected(event.target.value)}
                className={inputClass}
              />
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Save check
          </Button>
        </div>
      </form>
    </FormDialog>
  );
}
