import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { DefectFilters, DefectSort } from '@/lib/api/defects';

export const DEFECT_FILTER_KEYS = ['q', 'status', 'severity', 'assigneeId', 'reporterId', 'testCaseId', 'age'] as const;
const SORTS: readonly DefectSort[] = ['createdAt', 'updatedAt', 'title', 'severity', 'status'];

export type ParamPatch = Record<string, string | undefined>;

/** The page state lives in the URL, so that a filtered list, a page or a defect can be shared as a link. */
export function useDefectParams() {
  const [params, setParams] = useSearchParams();

  const filters = useMemo(() => {
    const result: DefectFilters = {};
    for (const key of DEFECT_FILTER_KEYS) {
      const value = params.get(key);
      if (value) result[key] = value;
    }
    return result;
  }, [params]);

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

  const sort = SORTS.find((name) => name === params.get('sort')) ?? 'createdAt';
  return {
    filters,
    hasFilters: Object.keys(filters).length > 0,
    sort,
    order: params.get('order') === 'asc' ? ('asc' as const) : ('desc' as const),
    page: Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
    view: params.get('view') === 'trends' ? ('trends' as const) : ('list' as const),
    weeks: Number(params.get('weeks')) || 12,
    defectId: params.get('defect'),
    update,
  };
}
