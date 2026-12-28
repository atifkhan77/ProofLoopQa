import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

const TONE = {
  error: { className: 'border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-400', role: 'alert', Icon: AlertCircle },
  success: { className: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', role: 'status', Icon: CheckCircle2 },
} as const;

export function Notice({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  const { className, role, Icon } = TONE[tone];
  return (
    <div role={role} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${className}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {label}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{children}</p>;
}
