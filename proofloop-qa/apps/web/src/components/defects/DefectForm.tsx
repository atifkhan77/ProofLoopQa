import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Loader2 } from 'lucide-react';
import { DEFECT_SEVERITIES, DEFECT_STATUSES, getDefect, type Defect } from '@/lib/api/defects';
import { getProjectTestCases, type TestCase } from '@/lib/api/test-cases';
import { getProjectMembers, type ProjectMember } from '@/lib/api/projects';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import SimilarDefectsHint from './SimilarDefectsHint';
import { FIELD, fullName, SEVERITY_LABELS, STATUS_LABELS } from './defect-format';
import { defectSchema, newDefectValues, saveEdit, saveNew, valuesOf, type DefectFormValues, type DefectInitialValues } from './defect-form';

interface DefectFormProps {
  projectId: string;
  existingDefect?: Defect | null;
  initialValues?: DefectInitialValues;
  onClose: () => void;
  onSuccess: (defect: Defect, isEdit: boolean) => void;
}

const field = `mt-1 ${FIELD}`;
const label = 'block text-sm font-medium text-foreground';
const hint = 'mt-1 text-xs text-sidebar-foreground';
const fieldError = 'mt-1 text-xs text-red-500';

/** Mounted each time the dialog opens, so it always starts from fresh values. */
export default function DefectForm({ projectId, existingDefect, initialValues, onClose, onSuccess }: DefectFormProps) {
  const [base, setBase] = useState(existingDefect ?? null); // the version being edited
  const [serverError, setServerError] = useState<string | null>(null);
  const [isOutdated, setIsOutdated] = useState(false);
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [testCasesFailed, setTestCasesFailed] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [membersFailed, setMembersFailed] = useState(false);
  const isEdit = base !== null;

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DefectFormValues>({
    resolver: zodResolver(defectSchema),
    defaultValues: existingDefect ? valuesOf(existingDefect) : newDefectValues(initialValues),
  });

  useEffect(() => {
    getProjectTestCases(projectId)
      .then(setTestCases)
      .catch(() => setTestCasesFailed(true));
    getProjectMembers(projectId)
      .then(setMembers)
      .catch(() => setMembersFailed(true));
  }, [projectId]);

  // A <select> cannot show a value whose option does not exist yet: apply it again once the
  // options are there, otherwise an assigned defect reads "Unassigned".
  useEffect(() => {
    setValue('assigneeId', getValues('assigneeId'));
    setValue('testCaseId', getValues('testCaseId'));
  }, [members, testCases, base, getValues, setValue]);

  const onSubmit = async (data: DefectFormValues) => {
    try {
      setServerError(null);
      const saved = base ? await saveEdit(base, data) : await saveNew(projectId, data, initialValues?.testExecutionId);
      onSuccess(saved, isEdit);
      onClose();
    } catch (error) {
      setIsOutdated(isEdit && getApiStatus(error) === 409);
      setServerError(getApiErrorMessage(error, `Failed to ${isEdit ? 'update' : 'create'} defect`));
    }
  };

  const loadLatest = async (defectId: string) => {
    try {
      const latest = await getDefect(defectId);
      setBase(latest);
      reset(valuesOf(latest));
      setServerError(null);
      setIsOutdated(false);
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Failed to load the latest version'));
    }
  };

  const statuses = base ? DEFECT_STATUSES.filter((s) => s === base.status || base.allowedTransitions.includes(s)) : DEFECT_STATUSES;
  // Deactivated since the assignment: no longer a member, but still the current value.
  const formerAssignee = base?.assignee && !members.some((m) => m.id === base.assigneeId) ? base.assignee : null;

  return (
    <>
      {serverError && (
        <div className="mb-4 flex shrink-0 flex-wrap items-center gap-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium">{serverError}</span>
          {isOutdated && base && (
            <button type="button" onClick={() => void loadLatest(base.id)} className="text-sm font-semibold underline">
              Discard my changes and load the latest version
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 overflow-y-auto pb-2 pr-2" noValidate>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="def-bugId" className={label}>Bug ID</label>
            {/* Disabled in edit mode (spec): the Bug ID cannot change. react-hook-form 7.91
                keeps the value of a natively disabled input (verified, ISSUE-LOG TEST-20). */}
            <input
              id="def-bugId"
              disabled={isEdit}
              placeholder="e.g., BUG-001"
              {...register('bugId')}
              aria-describedby={isEdit ? undefined : 'def-bugId-hint'}
              className={`${field} disabled:opacity-60`}
              autoComplete="off"
            />
            {!isEdit && <p id="def-bugId-hint" className={hint}>Leave empty to assign the next number.</p>}
          </div>
          <div>
            <label htmlFor="def-title" className={label}>Title</label>
            <input id="def-title" placeholder="Summary of the issue" {...register('title')} aria-invalid={!!errors.title} className={field} autoComplete="off" />
            {errors.title && <p className={fieldError}>{errors.title.message}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="def-severity" className={label}>Severity</label>
            <select id="def-severity" {...register('severity')} className={field}>
              {DEFECT_SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="def-status" className={label}>Status</label>
            <select id="def-status" {...register('status')} className={field}>
              {statuses.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="def-description" className={label}>Description</label>
          <textarea id="def-description" rows={3} {...register('description')} aria-invalid={!!errors.description} className={`${field} resize-none`} />
          {errors.description && <p className={fieldError}>{errors.description.message}</p>}
        </div>

        {!isEdit && <SimilarDefectsHint projectId={projectId} title={watch('title')} description={watch('description')} />}

        <div>
          <label htmlFor="def-steps" className={label}>Steps to Reproduce (Optional)</label>
          <textarea id="def-steps" rows={3} {...register('stepsToReproduce')} className={`${field} resize-none`} />
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-border pt-2 md:grid-cols-2">
          <div>
            <label htmlFor="def-tc" className={label}>Linked Test Case (Optional)</label>
            {/* The API does not accept testCaseId on update, so the link is fixed after creation. */}
            <select id="def-tc" {...register('testCaseId')} disabled={isEdit} className={`${field} disabled:opacity-60`}>
              <option value="">-- None --</option>
              {testCases.map((tc) => (
                <option key={tc.id} value={tc.id}>{tc.tcId} - {tc.title}</option>
              ))}
            </select>
            {isEdit && <p className={hint}>The linked test case cannot be changed after creation.</p>}
            {testCasesFailed && <p className="mt-1 text-xs text-yellow-500">Test cases could not be loaded.</p>}
          </div>
          <div>
            <label htmlFor="def-assignee" className={label}>Assignee (Optional)</label>
            <select id="def-assignee" {...register('assigneeId')} className={field}>
              <option value="">-- Unassigned --</option>
              {formerAssignee && <option value={formerAssignee.id}>{fullName(formerAssignee)}</option>}
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.firstName} {m.lastName} ({m.role}) - {m.email}
                </option>
              ))}
            </select>
            {isEdit && <p className={hint}>Select '-- Unassigned --' to remove current assignee.</p>}
            {membersFailed && <p className="mt-1 text-xs text-yellow-500">Team members could not be loaded.</p>}
          </div>
        </div>

        <div className="mt-4 flex shrink-0 justify-end space-x-3 border-t border-border pt-4">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent">
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {isEdit ? 'Update Defect' : 'Create Defect'}
          </button>
        </div>
      </form>
    </>
  );
}
