import { useCallback, useEffect, useRef, useState } from 'react';
import { getRunPage, type RunFilters, type RunPage } from '@/lib/api/automation';
import { getApiErrorMessage } from '@/lib/api-error';
import { startPolling } from './polling';
import { isActive } from './run-status';

export const PAGE_SIZE = 10;

/**
 * One page of run history. While a run on the page is PENDING or RUNNING it refreshes itself with
 * backoff; it stops when all of them are final and pauses while the tab is hidden.
 * Change `reloadKey` to load again (e.g. after a run was triggered).
 */
export function useRunHistory(automationProjectId: string, filters: RunFilters, page: number, reloadKey: number) {
  const [data, setData] = useState<RunPage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const { status, trigger, environmentId } = filters;

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const next = await getRunPage(automationProjectId, { status, trigger, environmentId }, PAGE_SIZE, page * PAGE_SIZE);
      if (request !== latestRequest.current) return; // a newer request (other page or filter) won
      setData(next);
      setError(null);
    } catch (err) {
      if (request === latestRequest.current) setError(getApiErrorMessage(err, 'Failed to load run history'));
    } finally {
      if (request === latestRequest.current) setIsLoading(false);
    }
  }, [automationProjectId, status, trigger, environmentId, page]);

  const refresh = useCallback(() => {
    setIsLoading(true);
    return load();
  }, [load]);

  useEffect(() => {
    const requests = latestRequest;
    void refresh();
    return () => {
      requests.current++; // ignore answers that arrive after a change or unmount
    };
  }, [refresh, reloadKey]);

  // A status change restarts the backoff: a run that just started may finish soon.
  const activeRuns = (data?.items ?? []).filter(isActive).map((run) => `${run.id}:${run.status}`).join();
  useEffect(() => {
    if (!activeRuns) return;
    const poller = startPolling({ poll: load, isHidden: () => document.hidden });
    document.addEventListener('visibilitychange', poller.visibilityChanged);
    return () => {
      document.removeEventListener('visibilitychange', poller.visibilityChanged);
      poller.stop();
    };
  }, [activeRuns, load]);

  return { runs: data?.items, total: data?.total ?? 0, isLoading, error, isLive: activeRuns !== '', refresh };
}
