import { useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cellClass, inputClass } from './styles';

export function ErrorAlert({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-center gap-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-sm font-medium">{message}</span>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function SuccessNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="flex items-center gap-2 rounded-md border border-green-500/20 bg-green-500/10 p-3 text-green-600 dark:text-green-500">
      <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{message}</span>
    </div>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="flex h-48 items-center justify-center" role="status" aria-label={label}>
      <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
    </div>
  );
}

export function SectionHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-sidebar-foreground">{children}</p>
    </div>
  );
}

interface DataTableProps {
  label: string;
  columns: string[];
  isEmpty: boolean;
  emptyText: string;
  isBusy?: boolean;
  children: ReactNode;
}

export function DataTable({ label, columns, isEmpty, emptyText, isBusy, children }: DataTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm">
      <table className="w-full text-left text-sm" aria-label={label} aria-busy={isBusy}>
        <thead className="border-b border-border bg-sidebar-accent/50 text-xs uppercase tracking-wider text-sidebar-foreground">
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className={`${cellClass} font-semibold`}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={`divide-y divide-border ${isBusy ? 'opacity-60' : ''}`}>
          {isEmpty ? (
            <tr>
              <td colSpan={columns.length} className="py-10 text-center text-sidebar-foreground">
                {emptyText}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

const BADGE_TONES = {
  positive: 'border-green-500/20 bg-green-500/10 text-green-600 dark:text-green-500',
  neutral: 'border-border bg-sidebar-accent text-sidebar-foreground',
  negative: 'border-red-500/20 bg-red-500/10 text-red-500',
};

export function StatusBadge({ tone, children }: { tone: keyof typeof BADGE_TONES; children: ReactNode }) {
  return <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${BADGE_TONES[tone]}`}>{children}</span>;
}

/** A credential the server will never show again. */
export function SecretOnce({ label, value, onDismiss }: { label: string; value: string; onDismiss: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState('copied');
    } catch {
      // No clipboard permission, or a page without HTTPS: leave the text selected instead.
      inputRef.current?.select();
      setCopyState('failed');
    }
  };

  return (
    <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-4">
      <label className="block text-sm font-medium text-foreground" htmlFor="secret-once">
        {label}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          id="secret-once"
          readOnly
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          className={`${inputClass} font-mono text-xs`}
        />
        <div className="flex gap-2">
          <Button onClick={() => void copy()}>
            {copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copyState === 'copied' ? 'Copied' : 'Copy'}
          </Button>
          <Button variant="outline" onClick={onDismiss}>
            Done
          </Button>
        </div>
      </div>
      <p className="text-xs text-sidebar-foreground" role="status">
        {copyState === 'failed'
          ? 'Copying was blocked by the browser. The text is selected: press Ctrl+C.'
          : 'Copy it now. It is shown only this once.'}
      </p>
    </div>
  );
}
