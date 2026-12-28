export const fieldClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

export const statusColor = (status: string) =>
  status === 'PASSED' ? 'text-green-500' : status === 'FAILED' ? 'text-red-500' : 'text-yellow-500';

export const formatTime = (iso: string) => new Date(iso).toLocaleString();
