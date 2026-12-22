import { AlertCircle, CheckCircle2 } from 'lucide-react';

export interface NoticeContent {
  success: boolean;
  message: string;
}

/** Result of an action: announced to screen readers, errors at once. */
export default function Notice({ notice }: { notice: NoticeContent | null }) {
  if (!notice) return null;
  const Icon = notice.success ? CheckCircle2 : AlertCircle;
  const tone = notice.success
    ? 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400'
    : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400';
  return (
    <div role={notice.success ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-md border p-3 text-sm font-medium ${tone}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{notice.message}</span>
    </div>
  );
}
