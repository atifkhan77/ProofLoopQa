import { useEffect, useState } from 'react';
import { getApiExecution, type ApiExecution } from '@/lib/api/api-intelligence';

const POLL_INTERVAL_MS = 1000;
const POLL_MAX_ATTEMPTS = 60;

/** Latest shown execution per request, so switching requests never shows another request's result. */
export function useExecutionResults() {
  const [results, setResults] = useState<Record<string, ApiExecution>>({});

  // Poll runs that are not finished. Execution is synchronous today, so results normally arrive
  // final and this does nothing; it keeps the UI ready for queued execution. Cleared on unmount.
  const pendingIds = Object.values(results)
    .filter((r) => r.status === 'PENDING')
    .map((r) => r.id)
    .join(',');
  useEffect(() => {
    if (!pendingIds) return;
    let cancelled = false;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      const latest = await Promise.all(pendingIds.split(',').map((id) => getApiExecution(id).catch(() => null)));
      if (cancelled) return;
      setResults((prev) => {
        const next = { ...prev };
        for (const execution of latest) if (execution) next[execution.requestId] = execution;
        return next;
      });
      if (attempts >= POLL_MAX_ATTEMPTS) clearInterval(timer);
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingIds]);

  const show = (execution: ApiExecution) => setResults((prev) => ({ ...prev, [execution.requestId]: execution }));
  return { results, show };
}
