import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { z } from 'zod';
import ErrorAlert from '@/components/risks/ErrorAlert';
import RiskDialog from '@/components/risks/RiskDialog';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getEnvironments, type Environment } from '@/lib/api/automation';
import { getProjectTestCases, type TestCase } from '@/lib/api/test-cases';
import { createTestCycle, type TestCycle } from '@/lib/api/test-cycles';
import CheckList from './CheckList';
import { toCheckListItems } from './test-case-items';

const formSchema = z.object({
  name: z.string().trim().min(1, 'Cycle name is required').max(200, 'Cycle name is limited to 200 characters'),
  description: z.string().trim().max(2000, 'Description is limited to 2000 characters'),
  environmentId: z.string(),
});

type FormValues = z.infer<typeof formSchema>;

interface CreateTestCycleModalProps {
  projectId: string;
  onClose: () => void;
  onSuccess: (cycle: TestCycle) => void;
  /** Preselected test cases; all test cases of the project when omitted. */
  initialTestCaseIds?: readonly string[];
  initialName?: string;
}

const inputClass =
  'w-full rounded-md border border-border bg-sidebar px-3 py-2 text-sm text-foreground placeholder:text-sidebar-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

export default function CreateTestCycleModal(props: CreateTestCycleModalProps) {
  const { projectId, onClose } = props;
  const load = useCallback(() => Promise.all([getEnvironments(projectId), getProjectTestCases(projectId)]), [projectId]);
  const { data, error } = useLoad(load);
  return (
    <RiskDialog title="New Test Execution Cycle" onClose={onClose}>
      {error ? (
        <ErrorAlert message={getApiErrorMessage(error, 'Failed to load environments and test cases')} />
      ) : data ? (
        <CycleForm {...props} environments={data[0]} testCases={data[1]} />
      ) : (
        <div className="flex h-32 items-center justify-center" role="status" aria-label="Loading test cases">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
    </RiskDialog>
  );
}

type CycleFormProps = CreateTestCycleModalProps & { environments: Environment[]; testCases: TestCase[] };

function CycleForm({ projectId, onClose, onSuccess, initialTestCaseIds, initialName = '', environments, testCases }: CycleFormProps) {
  const [selected, setSelected] = useState(() => {
    const wanted = initialTestCaseIds && new Set(initialTestCaseIds);
    return new Set(testCases.map(({ id }) => id).filter((id) => !wanted || wanted.has(id)));
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: { name: initialName, description: '', environmentId: '' } });

  const onSubmit = async (values: FormValues) => {
    if (selected.size === 0) {
      setServerError('Please select at least one test case for this cycle');
      return;
    }
    try {
      setServerError(null);
      const cycle = await createTestCycle(projectId, {
        name: values.name,
        description: values.description || undefined,
        environmentId: values.environmentId || undefined,
        testCaseIds: [...selected],
      });
      onClose();
      onSuccess(cycle);
    } catch (err) {
      setServerError(getApiErrorMessage(err, 'Failed to create test cycle'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && <ErrorAlert message={serverError} />}
      <div>
        <label htmlFor="cycle-name" className="mb-1 block text-xs font-medium text-foreground">
          Cycle Name <span aria-hidden="true">*</span>
        </label>
        <input
          id="cycle-name"
          type="text"
          required
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? 'cycle-name-error' : undefined}
          placeholder="e.g., Release 2.0 Regression Cycle"
          className={inputClass}
          {...register('name')}
        />
        {errors.name && <p id="cycle-name-error" className="mt-1 text-xs text-destructive">{errors.name.message}</p>}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="cycle-env" className="mb-1 block text-xs font-medium text-foreground">
            Target Environment (Optional)
          </label>
          <select id="cycle-env" className={inputClass} {...register('environmentId')}>
            <option value="">No environment</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name} {env.baseUrl ? `(${env.baseUrl})` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="cycle-desc" className="mb-1 block text-xs font-medium text-foreground">
            Description (Optional)
          </label>
          <input id="cycle-desc" type="text" placeholder="Scope, build number or target version" className={inputClass} {...register('description')} />
          {errors.description && <p className="mt-1 text-xs text-destructive">{errors.description.message}</p>}
        </div>
      </div>
      <CheckList
        title="Test cases"
        items={toCheckListItems(testCases)}
        selected={selected}
        onChange={setSelected}
        filterPlaceholder="Filter test cases..."
        emptyText="No test cases exist in this project yet."
      />
      <div className="flex justify-end gap-3 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting || testCases.length === 0}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          Create Test Cycle
        </Button>
      </div>
    </form>
  );
}
