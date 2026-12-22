import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2 } from 'lucide-react';
import { createTestCase, getTestCase, updateTestCase, type TestCase } from '@/lib/api/test-cases';
import type { RequirementSummary } from '@/lib/api/requirements';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import Modal from './Modal';
import StepsEditor from './StepsEditor';
import { AUTOMATION_STATUSES, PRIORITIES, TEST_TYPES, optionLabel } from './labels';
import { testCaseFormSchema, toCreateData, toForm, toUpdateData, type TestCaseForm } from './test-case-form';

interface TestCaseModalProps {
  projectId: string;
  /** Full test case including steps to edit it; omitted to create one. */
  testCase?: TestCase;
  requirements: RequirementSummary[];
  onClose: () => void;
  onSaved: (testCase: TestCase) => void;
}

const labelClass = 'block text-sm font-medium text-foreground';
const inputClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60';

/** Mount to open, unmount to close: every opening starts with a fresh form. */
export default function TestCaseModal({ projectId, testCase, requirements, onClose, onSaved }: TestCaseModalProps) {
  // The stored version this edit is based on; replaced when the user loads the latest one.
  const [base, setBase] = useState(testCase);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);
  const { register, control, handleSubmit, reset, formState } = useForm<TestCaseForm>({
    resolver: zodResolver(testCaseFormSchema),
    defaultValues: toForm(testCase),
  });
  const { errors, isSubmitting } = formState;

  const save = async (form: TestCaseForm) => {
    if (!base) return createTestCase(projectId, toCreateData(form));
    const changes = toUpdateData(base, form);
    return changes ? updateTestCase(base.id, changes) : base;
  };

  const onSubmit = async (form: TestCaseForm) => {
    setServerError(null);
    try {
      onSaved(await save(form));
    } catch (error) {
      setIsStale(!!base && getApiStatus(error) === 409);
      setServerError(getApiErrorMessage(error, base ? 'Failed to save test case' : 'Failed to create test case'));
    }
  };

  const loadLatest = async () => {
    if (!base) return;
    try {
      const latest = await getTestCase(base.id);
      setBase(latest);
      reset(toForm(latest));
      setIsStale(false);
      setServerError(null);
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Failed to load the latest version'));
    }
  };

  const text = (name: 'tcId' | 'title', id: string, label: string, placeholder?: string) => (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input
        id={id}
        placeholder={placeholder}
        {...register(name)}
        disabled={name === 'tcId' && !!base}
        aria-invalid={!!errors[name]}
        aria-describedby={errors[name] ? `${id}-error` : undefined}
        className={inputClass}
        autoComplete="off"
        autoFocus={name === (base ? 'title' : 'tcId')}
      />
      {errors[name] && <p id={`${id}-error`} className="mt-1 text-xs text-red-500">{errors[name].message}</p>}
    </div>
  );

  const area = (name: 'description' | 'testData' | 'preconditions', label: string, placeholder?: string) => (
    <div>
      <label htmlFor={`tc-${name}`} className={labelClass}>{label}</label>
      <textarea id={`tc-${name}`} {...register(name)} rows={2} placeholder={placeholder} className={inputClass} />
    </div>
  );

  const select = (name: 'testType' | 'priority' | 'automationStatus', label: string, values: readonly string[]) => {
    const stored = base?.[name];
    return (
      <div>
        <label htmlFor={`tc-${name}`} className={labelClass}>{label}</label>
        <select id={`tc-${name}`} {...register(name)} className={inputClass}>
          {stored !== undefined && !values.includes(stored) && <option value={stored}>{stored} (not supported)</option>}
          {values.map((value) => <option key={value} value={value}>{optionLabel(value)}</option>)}
        </select>
      </div>
    );
  };

  return (
    <Modal title={base ? `Edit ${base.tcId}` : 'Design Test Case'} onClose={onClose}>
      {serverError && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span role="alert" className="flex-1 text-sm font-medium">{serverError}</span>
          {isStale && (
            <Button type="button" variant="outline" size="sm" className="text-foreground" onClick={() => void loadLatest()}>
              Discard my changes and load latest
            </Button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {text('tcId', 'tc-id', 'Test Case ID', 'e.g., TC-001')}
              <div>
                <label htmlFor="tc-req" className={labelClass}>Link Requirement (Optional)</label>
                <select id="tc-req" {...register('requirementId')} className={inputClass}>
                  <option value="">-- Standalone Test --</option>
                  {requirements.map((req) => <option key={req.id} value={req.id}>{req.reqId}: {req.title}</option>)}
                </select>
              </div>
            </div>
            {text('title', 'tc-title', 'Title')}
            {area('description', 'Description (Optional)')}
            {area('testData', 'Test Data (Optional)', 'e.g., user@example.com, ValidPassword123')}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {select('testType', 'Type', TEST_TYPES)}
              {select('priority', 'Priority', PRIORITIES)}
              {select('automationStatus', 'Automation', AUTOMATION_STATUSES)}
            </div>
            {area('preconditions', 'Preconditions (Optional)')}
            <div>
              <label htmlFor="tc-tags" className={labelClass}>Tags (Optional)</label>
              <input id="tc-tags" {...register('tags')} placeholder="e.g., smoke, checkout" className={inputClass} autoComplete="off" aria-describedby="tc-tags-help" />
              <p id="tc-tags-help" className="mt-1 text-xs text-sidebar-foreground">Separate with commas.</p>
            </div>
          </div>
          <StepsEditor control={control} register={register} errors={errors.steps} />
        </div>

        <div className="mt-6 flex justify-end gap-3 border-t border-border pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
            {base ? 'Save Changes' : 'Save Test Case'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
