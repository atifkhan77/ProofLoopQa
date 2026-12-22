import { useEffect, useRef, useState } from 'react';
import { useFieldArray, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TestCaseForm } from './test-case-form';

const inputClass =
  'block w-full resize-y rounded-md border border-transparent bg-transparent px-1 py-1 text-sm text-foreground focus:border-primary focus:bg-sidebar focus:outline-none focus:ring-1 focus:ring-primary';

interface StepsEditorProps {
  control: Control<TestCaseForm>;
  register: UseFormRegister<TestCaseForm>;
  errors: FieldErrors<TestCaseForm>['steps'];
}

/** Steps are numbered by position; the server assigns the same 1..n. */
export default function StepsEditor({ control, register, errors }: StepsEditorProps) {
  const { fields, append, remove, move } = useFieldArray({ control, name: 'steps' });
  const listRef = useRef<HTMLOListElement>(null);
  const [moved, setMoved] = useState<{ to: number; direction: 'up' | 'down' } | null>(null);

  // The browser drops focus when a row is re-inserted. Give it back to the same step, so that it can
  // be moved further with the keyboard; at either end the opposite button is the enabled one.
  useEffect(() => {
    if (!moved) return;
    const buttons = [...(listRef.current?.children[moved.to]?.querySelectorAll<HTMLButtonElement>('[data-move]') ?? [])];
    const target = buttons.find((button) => button.dataset.move === moved.direction && !button.disabled) ?? buttons.find((button) => !button.disabled);
    target?.focus();
  }, [moved]);

  const moveStep = (from: number, direction: 'up' | 'down') => {
    const to = direction === 'up' ? from - 1 : from + 1;
    move(from, to);
    setMoved({ to, direction });
  };

  const field = (index: number, name: 'action' | 'expectedResult', label: string, placeholder: string) => {
    const message = errors?.[index]?.[name]?.message;
    const errorId = `tc-step-${index}-${name}-error`;
    return (
      <div>
        <textarea
          rows={1}
          aria-label={`Step ${index + 1} ${label}`}
          placeholder={placeholder}
          {...register(`steps.${index}.${name}`)}
          aria-invalid={!!message}
          aria-describedby={message ? errorId : undefined}
          className={inputClass}
        />
        {message && <p id={errorId} className="text-xs text-red-500">{message}</p>}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col space-y-4 md:border-l md:border-border md:pl-6">
      <div className="flex items-center justify-between">
        <span className="block text-sm font-semibold text-foreground">Execution Steps</span>
        <Button type="button" variant="ghost" size="xs" onClick={() => append({ action: '', expectedResult: '' })}>
          <Plus aria-hidden="true" /> Add Step
        </Button>
      </div>
      <p className="sr-only" role="status">{moved && `Step moved to position ${moved.to + 1}`}</p>

      <ol ref={listRef} className="max-h-[50vh] flex-1 space-y-3 overflow-y-auto pr-2" aria-label="Execution steps">
        {fields.map((item, index) => (
          <li key={item.id} className="rounded-lg border border-border bg-background p-3 shadow-sm">
            <div className="flex items-center gap-1">
              <span
                aria-hidden="true"
                className="mr-auto flex h-5 min-w-5 items-center justify-center rounded-full border border-border bg-sidebar-accent text-xs font-bold text-foreground"
              >
                {index + 1}
              </span>
              <Button type="button" variant="ghost" size="icon-xs" data-move="up" disabled={index === 0} onClick={() => moveStep(index, 'up')} aria-label={`Move step ${index + 1} up`}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon-xs" data-move="down" disabled={index === fields.length - 1} onClick={() => moveStep(index, 'down')} aria-label={`Move step ${index + 1} down`}>
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" size="icon-xs" onClick={() => remove(index)} aria-label={`Remove step ${index + 1}`} className="hover:text-red-500">
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-1 space-y-2">
              {field(index, 'action', 'action', 'Action to perform...')}
              <div className="border-t border-border/50 pt-2">{field(index, 'expectedResult', 'expected result', 'Expected result...')}</div>
            </div>
          </li>
        ))}
        {fields.length === 0 && <li className="py-6 text-center text-sm italic text-sidebar-foreground">No execution steps defined.</li>}
      </ol>
    </div>
  );
}
