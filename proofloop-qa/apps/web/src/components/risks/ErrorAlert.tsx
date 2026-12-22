import { AlertCircle } from 'lucide-react';

export default function ErrorAlert({ message }: { message: string }) {
  return (
    <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-700 dark:text-red-400" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{message}</span>
    </div>
  );
}
