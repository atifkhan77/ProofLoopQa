import type { ComponentProps, ReactNode } from 'react';
import { inputClass } from './risk-display';

interface FieldProps {
  id: string;
  label: string;
  error?: string;
}

const aria = (id: string, error?: string) => ({
  id,
  'aria-invalid': !!error,
  'aria-describedby': error ? `${id}-error` : undefined,
});

function FieldFrame({ id, label, error, children }: FieldProps & { children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

export function InputField({ id, label, error, ...input }: FieldProps & ComponentProps<'input'>) {
  return (
    <FieldFrame id={id} label={label} error={error}>
      <input {...input} {...aria(id, error)} className={inputClass} autoComplete="off" />
    </FieldFrame>
  );
}

/** Whole number from 1 to 5. */
export function ScaleField(props: FieldProps & ComponentProps<'input'>) {
  return <InputField type="number" min={1} max={5} step={1} {...props} />;
}

export function TextAreaField({ id, label, error, ...textarea }: FieldProps & ComponentProps<'textarea'>) {
  return (
    <FieldFrame id={id} label={label} error={error}>
      <textarea {...textarea} {...aria(id, error)} className={`${inputClass} resize-y`} />
    </FieldFrame>
  );
}

export function SelectField({ id, label, error, ...select }: FieldProps & ComponentProps<'select'>) {
  return (
    <FieldFrame id={id} label={label} error={error}>
      <select {...select} {...aria(id, error)} className={inputClass} />
    </FieldFrame>
  );
}
