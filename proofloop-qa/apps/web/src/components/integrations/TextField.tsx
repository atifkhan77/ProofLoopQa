import type { ComponentProps } from 'react';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'onChange'> {
  id: string;
  label: string;
  hint?: string;
  onChange: (value: string) => void;
}

export default function TextField({ id, label, hint, onChange, required, ...input }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-foreground">
        {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
      </label>
      <input
        {...input}
        id={id}
        required={required}
        autoComplete="off"
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60"
      />
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-sidebar-foreground">{hint}</p>}
    </div>
  );
}
