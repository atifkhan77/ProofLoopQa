import { useCallback, useEffect, useRef, useState } from 'react';
import { getProjectDefectsPage, type DefectPage, type DefectPageParams } from '@/lib/api/defects';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';

/** Server-side page of defects. `params` must be memoized; null switches loading off. */
export function useDefectList(projectId: string, params: DefectPageParams | null) {
  const [page, setPage] = useState<DefectPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!params) return;
    const seq = ++requestSeq.current; // ignore responses that arrive after a newer request
    setIsLoading(true);
    getProjectDefectsPage(projectId, params)
      .then((loaded) => {
        if (seq !== requestSeq.current) return;
        setPage(loaded);
        setError(null);
      })
      .catch((err) => {
        if (seq !== requestSeq.current) return;
        const status = getApiStatus(err);
        if (status === 404) setError('Project not found');
        else setError(status === 400 ? getApiErrorMessage(err, 'Invalid filter') : 'Failed to load defects');
      })
      .finally(() => {
        if (seq === requestSeq.current) setIsLoading(false);
      });
  }, [projectId, params, revision]);

  const reload = useCallback(() => setRevision((r) => r + 1), []);
  return { page, error, isLoading, reload };
}
