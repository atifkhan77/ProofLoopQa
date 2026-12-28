import { AlertCircle } from 'lucide-react';

export default function ErrorNotice({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-foreground">
      <AlertCircle className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}
