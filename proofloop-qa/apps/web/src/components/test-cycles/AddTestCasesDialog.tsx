import { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import RiskDialog from '@/components/risks/RiskDialog';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getProjectTestCases } from '@/lib/api/test-cases';
import { addTestCasesToCycle, type TestCycle } from '@/lib/api/test-cycles';
import CheckList from './CheckList';
import { toCheckListItems } from './test-case-items';

interface AddTestCasesDialogProps {
  cycle: TestCycle;
  onClose: () => void;
  onAdded: () => void;
}

/** Offers only test cases that are not in the cycle yet. */
export default function AddTestCasesDialog({ cycle, onClose, onAdded }: AddTestCasesDialogProps) {
  const load = useCallback(() => getProjectTestCases(cycle.projectId), [cycle.projectId]);
  const { data, error } = useLoad(load);
  const [selected, setSelected] = useState(new Set<string>());
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const present = new Set(cycle.executions?.map(({ testCase }) => testCase.id));
  const items = toCheckListItems((data ?? []).filter(({ id }) => !present.has(id)));

  const add = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await addTestCasesToCycle(cycle.id, [...selected]);
      onClose();
      onAdded();
    } catch (err) {
      setSaveError(getApiErrorMessage(err, 'Failed to add test cases'));
      setIsSaving(false);
    }
  };

  const message = saveError ?? (error ? getApiErrorMessage(error, 'Failed to load test cases') : null);
  return (
    <RiskDialog title={`Add test cases to ${cycle.cycleId}`} onClose={onClose}>
      <div className="space-y-4">
        {message && <ErrorAlert message={message} />}
        {data ? (
          <CheckList
            title="Test cases"
            items={items}
            selected={selected}
            onChange={setSelected}
            filterPlaceholder="Filter test cases..."
            emptyText="Every test case of this project is already in the cycle."
          />
        ) : (
          !error && <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" aria-label="Loading test cases" />
        )}
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={() => void add()} disabled={isSaving || selected.size === 0}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />}
            Add {selected.size > 0 ? selected.size : ''} to cycle
          </Button>
        </div>
      </div>
    </RiskDialog>
  );
}
