import { useCallback, useEffect, useState } from 'react';
import type { Requirement, RequirementFilters, RequirementPage } from '@/lib/api/requirements';

export const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

type FetchPage = (filters: RequirementFilters, limit: number, offset: number) => Promise<RequirementPage>;

/**
 * Server-side filtered and paged requirement list. `fetchPage` must be stable (useCallback): a new
 * function means a new source and loads its first page.
 */
export function useRequirementList(fetchPage: FetchPage) {
  const [filters, setFilterState] = useState<RequirementFilters>({});
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState<Requirement[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const q = useDebounced(filters.q ?? '', SEARCH_DELAY_MS);
  const { status, priority, moduleId } = filters;

  useEffect(() => {
    let isCurrent = true;
    setIsLoading(true);
    fetchPage({ q, status, priority, moduleId }, PAGE_SIZE, page * PAGE_SIZE)
      .then((result) => {
        if (!isCurrent) return;
        setError(null);
        setTotal(result.total);
        // The last row of the last page was deleted: show the page that is now the last one.
        if (result.rows.length === 0 && result.total > 0) setPage(Math.ceil(result.total / PAGE_SIZE) - 1);
        else setRows(result.rows);
      })
      .catch((err: unknown) => isCurrent && setError(err))
      .finally(() => isCurrent && setIsLoading(false));
    // A slower answer to an older query must not replace a newer one.
    return () => {
      isCurrent = false;
    };
  }, [fetchPage, q, status, priority, moduleId, page, version]);

  const setFilters = useCallback((change: RequirementFilters) => {
    setFilterState((previous) => ({ ...previous, ...change }));
    setPage(0);
  }, []);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const hasFilters = Boolean(filters.q || status || priority || moduleId);

  return { rows, total, page, setPage, filters, setFilters, hasFilters, isLoading, error, reload };
}

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
