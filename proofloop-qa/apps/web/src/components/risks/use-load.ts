import { useEffect, useState } from 'react';

interface LoadResult<T> {
  data: T | null;
  error: unknown;
  source: { load: () => Promise<T>; version: number } | null;
}

/**
 * Runs `load` on mount and whenever `load` (memoize it) or `version` changes. The previous data
 * stays available while the next request runs; answers that arrive out of order are dropped.
 */
export function useLoad<T>(load: () => Promise<T>, version = 0) {
  const [result, setResult] = useState<LoadResult<T>>({ data: null, error: null, source: null });

  useEffect(() => {
    let isCurrent = true;
    const source = { load, version };
    load().then(
      (data) => isCurrent && setResult({ data, error: null, source }),
      (error: unknown) => isCurrent && setResult({ data: null, error, source }),
    );
    return () => {
      isCurrent = false;
    };
  }, [load, version]);

  const { data, error, source } = result;
  return { data, error, isLoading: source?.load !== load || source.version !== version };
}
