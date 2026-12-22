import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemPage } from '@/lib/api/defects';

/**
 * "Show more" list: `reload` starts again with as many items as are shown now. `load` must be
 * stable (useCallback); a new one resets the list.
 */
export function useItemPages<T>(load: (limit: number, offset: number) => Promise<ItemPage<T>>, pageSize: number) {
  const [page, setPage] = useState<ItemPage<T> | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const requestSeq = useRef(0);

  const request = useCallback(
    async (limit: number, offset: number, previous: T[]) => {
      const seq = ++requestSeq.current; // ignore responses that arrive after a newer request
      try {
        const next = await load(limit, offset);
        if (seq !== requestSeq.current) return;
        setPage({ items: [...previous, ...next.items], total: next.total });
        setHasFailed(false);
      } catch {
        if (seq === requestSeq.current) setHasFailed(true);
      }
    },
    [load],
  );

  useEffect(() => {
    setPage(null);
    void request(pageSize, 0, []);
    const seq = requestSeq;
    return () => {
      seq.current++; // the response of the previous list is ignored
    };
  }, [request, pageSize]);

  const items = page?.items ?? [];
  return {
    items,
    total: page?.total ?? 0,
    isLoading: page === null && !hasFailed,
    hasFailed,
    hasMore: page !== null && items.length < page.total,
    showMore: () => request(pageSize, items.length, items),
    // One extra: an item that was just added is included. 200 is the API's page limit.
    reload: () => request(Math.min(200, Math.max(pageSize, items.length + 1)), 0, []),
  };
}
