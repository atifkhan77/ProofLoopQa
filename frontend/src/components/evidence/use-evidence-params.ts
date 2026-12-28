import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { EvidenceFilters } from '@/lib/api/evidence';

const FILTER_KEYS = ['q', 'status', 'automationProjectId', 'environmentId', 'artifact'] as const;

export type ParamPatch = Record<string, string | undefined>;

/** Filters, page and selected run live in the URL, so that a run's evidence can be shared as a link. */
export function useEvidenceParams() {
  const [params, setParams] = useSearchParams();

  // Depends on the filter values only: selecting a run must not load the list again.
  const filterKey = JSON.stringify(FILTER_KEYS.flatMap((key) => (params.get(key) ? [[key, params.get(key)]] : [])));
  const filters = useMemo(() => Object.fromEntries(JSON.parse(filterKey) as Array<[string, string]>) as EvidenceFilters, [filterKey]);

  /**
   * undefined or '' removes a parameter. Starts from the address bar: the router's own value is that
   * of the last finished render, so two quick changes would undo each other.
   */
  const update = useCallback(
    (patch: ParamPatch, options?: { replace?: boolean }) =>
      setParams(() => {
        const next = new URLSearchParams(window.location.search);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      }, options),
    [setParams],
  );

  return {
    filters,
    hasFilters: Object.keys(filters).length > 0,
    page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
    runId: params.get('run'),
    update,
  };
}
