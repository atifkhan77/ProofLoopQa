import { useCallback, useEffect, useState } from 'react';
import { getApiErrorMessage } from '@/lib/api-error';

interface Loaded<T> {
  load: () => Promise<T>;
  version: number;
  data: T | null;
  error: string | null;
}

/**
 * Loads data on mount, when `load` changes (keep it stable with useCallback) and on `reload()`.
 * The previous data stays available while newer data is on its way; late answers are ignored.
 */
export function useResource<T>(load: () => Promise<T>, errorMessage: string) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<Loaded<T> | null>(null);

  useEffect(() => {
    let isCurrent = true;
    load().then(
      (data) => isCurrent && setState({ load, version, data, error: null }),
      (error: unknown) =>
        isCurrent && setState((prev) => ({ load, version, data: prev?.data ?? null, error: getApiErrorMessage(error, errorMessage) })),
    );
    return () => {
      isCurrent = false;
    };
  }, [load, version, errorMessage]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);

  return {
    data: state?.data ?? null,
    error: state?.error ?? null,
    isLoading: state === null || state.load !== load || state.version !== version,
    reload,
  };
}
