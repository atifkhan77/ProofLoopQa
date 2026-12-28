import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { TestCasePriority, TestType } from '@/lib/api/test-cases';
import { draftProblem, newStep, type EditableDraft, type EditableStep } from './draft-model';
import { TECHNIQUE_LABELS } from './technique-labels';

const PRIORITIES: TestCasePriority[] = ['HIGH', 'MEDIUM', 'LOW'];
const TEST_TYPES: TestType[] = ['FUNCTIONAL', 'UI', 'API', 'DATABASE', 'REGRESSION', 'SECURITY'];

const fieldClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';
const labelClass = 'block text-xs font-medium text-sidebar-foreground';

interface DraftCardProps {
  draft: EditableDraft;
  number: number;
  onChange: (change: Partial<EditableDraft>) => void;
}

export function DraftCard({ draft, number, onChange }: DraftCardProps) {
  const id = `draft-${draft.key}`;
  const problem = draft.isSelected ? draftProblem(draft) : null;
  const duplicate = draft.possibleDuplicate;

  return (
    <li className="space-y-4 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-5" aria-label={`Draft ${number}`}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-foreground">
          <input type="checkbox" className="size-4 accent-primary" checked={draft.isSelected} onChange={(e) => onChange({ isSelected: e.target.checked })} />
          Save draft {number}
        </label>
        <Badge variant="outline">{TECHNIQUE_LABELS[draft.technique]}</Badge>
      </div>

      {duplicate && (
        <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden="true" />
          <span className="min-w-0 break-words">
            Possible duplicate of{' '}
            <Link to={`/test-cases/${duplicate.testCaseId}`} target="_blank" className="font-medium text-primary underline underline-offset-2">
              {duplicate.tcId}
            </Link>{' '}
            ({Math.round(duplicate.similarity * 100)}% similar title): {duplicate.title}
          </span>
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-title`} className={labelClass}>Title</label>
          <input id={`${id}-title`} className={fieldClass} maxLength={200} value={draft.title} onChange={(e) => onChange({ title: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${id}-priority`} className={labelClass}>Priority</label>
          <select id={`${id}-priority`} className={fieldClass} value={draft.priority} onChange={(e) => onChange({ priority: e.target.value as TestCasePriority })}>
            {PRIORITIES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-type`} className={labelClass}>Type</label>
          <select id={`${id}-type`} className={fieldClass} value={draft.testType} onChange={(e) => onChange({ testType: e.target.value as TestType })}>
            {TEST_TYPES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-description`} className={labelClass}>Description</label>
          <textarea id={`${id}-description`} rows={2} maxLength={4000} className={fieldClass} value={draft.description} onChange={(e) => onChange({ description: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-preconditions`} className={labelClass}>Preconditions</label>
          <textarea id={`${id}-preconditions`} rows={2} maxLength={2000} className={fieldClass} value={draft.preconditions} onChange={(e) => onChange({ preconditions: e.target.value })} />
        </div>
      </div>

      <DraftSteps steps={draft.steps} onChange={(steps) => onChange({ steps })} />
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    </li>
  );
}

function DraftSteps({ steps, onChange }: { steps: EditableStep[]; onChange: (steps: EditableStep[]) => void }) {
  const update = (key: string, change: Partial<EditableStep>) => onChange(steps.map((step) => (step.key === key ? { ...step, ...change } : step)));

  return (
    <div className="space-y-2">
      <h4 className={labelClass}>Steps</h4>
      <ol className="space-y-2">
        {steps.map((step, index) => (
          <li key={step.key} className="grid grid-cols-[1fr_auto] items-start gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <textarea
              rows={2}
              maxLength={2000}
              aria-label={`Step ${index + 1} action`}
              placeholder="Action"
              className={`${fieldClass} col-start-1`}
              value={step.action}
              onChange={(e) => update(step.key, { action: e.target.value })}
            />
            <textarea
              rows={2}
              maxLength={2000}
              aria-label={`Step ${index + 1} expected result`}
              placeholder="Expected result"
              className={`${fieldClass} col-start-1 sm:col-start-2`}
              value={step.expectedResult}
              onChange={(e) => update(step.key, { expectedResult: e.target.value })}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              className="col-start-2 row-start-1 mt-1 sm:col-start-3"
              aria-label={`Remove step ${index + 1}`}
              onClick={() => onChange(steps.filter(({ key }) => key !== step.key))}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      <Button variant="outline" size="sm" disabled={steps.length >= 30} onClick={() => onChange([...steps, newStep()])}>
        <Plus aria-hidden="true" /> Add step
      </Button>
    </div>
  );
}
