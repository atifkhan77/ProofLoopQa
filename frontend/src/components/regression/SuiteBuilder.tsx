import { useCallback, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import CheckList from '@/components/test-cycles/CheckList';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getModules } from '@/lib/api/projects';
import { proposeSuite, type SuiteProposal } from '@/lib/api/regression';
import { getProjectRequirements } from '@/lib/api/requirements';
import { parseBudget } from './regression-display';
import SuiteReview from './SuiteReview';

const MAX_BUDGET = 500; // apps/api/src/validations/regression.validation.ts
const DEFAULT_BUDGET = '20';

export default function SuiteBuilder({ projectId, canCreate }: { projectId: string; canCreate: boolean }) {
  const load = useCallback(() => Promise.all([getModules(projectId), getProjectRequirements(projectId)]), [projectId]);
  const { data, error: loadError } = useLoad(load);
  const [budget, setBudget] = useState(DEFAULT_BUDGET);
  const [modules, setModules] = useState(new Set<string>());
  const [requirements, setRequirements] = useState(new Set<string>());
  const [result, setResult] = useState<{ number: number; proposal: SuiteProposal } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const propose = async (event: FormEvent) => {
    event.preventDefault();
    const size = parseBudget(budget, MAX_BUDGET);
    if (size === null) {
      setError(`Budget must be a whole number from 1 to ${MAX_BUDGET}`);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const proposal = await proposeSuite(projectId, { budget: size, changedModuleIds: [...modules], changedRequirementIds: [...requirements] });
      setResult((previous) => ({ number: (previous?.number ?? 0) + 1, proposal }));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to propose a suite'));
    } finally {
      setIsLoading(false);
    }
  };

  const message = error ?? (loadError ? getApiErrorMessage(loadError, 'Failed to load modules and requirements') : null);
  return (
    <div className="space-y-6">
      <form onSubmit={(event) => void propose(event)} noValidate className="space-y-4 rounded-xl border border-border bg-sidebar p-4">
        <p className="text-sm text-sidebar-foreground">
          First covers each requirement whose current risk is high or critical, then fills the budget with the highest scores. Every score lists its reasons.
        </p>
        {message && <ErrorAlert message={message} />}
        <div>
          <label htmlFor="suite-budget" className="mb-1 block text-xs font-medium text-foreground">
            Budget (maximum number of test cases)
          </label>
          <input
            id="suite-budget"
            type="number"
            min={1}
            max={MAX_BUDGET}
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            className="w-32 rounded-md border border-border bg-sidebar px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        {data && (
          <details>
            <summary className="cursor-pointer text-sm font-medium text-foreground">
              What changed? (optional{modules.size + requirements.size > 0 && `, ${modules.size + requirements.size} selected`})
            </summary>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <CheckList
                title="Changed modules"
                items={data[0].map(({ id, name }) => ({ id, code: name, label: '' }))}
                selected={modules}
                onChange={setModules}
                filterPlaceholder="Filter modules..."
                emptyText="This project has no modules."
              />
              <CheckList
                title="Changed requirements"
                items={data[1].map(({ id, reqId, title }) => ({ id, code: reqId, label: title }))}
                selected={requirements}
                onChange={setRequirements}
                filterPlaceholder="Filter requirements..."
                emptyText="This project has no requirements."
              />
            </div>
          </details>
        )}
        <Button type="submit" disabled={isLoading}>
          {isLoading && <Loader2 className="animate-spin" aria-hidden="true" />}
          Propose suite
        </Button>
      </form>
      {result && <SuiteReview key={result.number} projectId={projectId} proposal={result.proposal} canCreate={canCreate} />}
    </div>
  );
}
