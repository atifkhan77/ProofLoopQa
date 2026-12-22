import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { ReportQuery } from '@/lib/api/reports';
import { browserTimeZone } from './report-dates';

const KEYS = ['from', 'to', 'tz', 'moduleId', 'testCycleId'] as const;

/** The filters live in the URL, so a report can be reloaded and shared. */
export function useReportParams() {
  const [params, setParams] = useSearchParams();
  const text = params.toString();
  const query = useMemo((): ReportQuery & { tz: string } => {
    const current = new URLSearchParams(text);
    const entries = KEYS.flatMap((key) => (current.get(key) ? [[key, current.get(key)]] : []));
    return { tz: browserTimeZone(), ...Object.fromEntries(entries) };
  }, [text]);

  /** The zone is always written: the days in a shared link must mean the same to every reader. */
  const update = (patch: ReportQuery) => {
    const next = { ...query, ...patch };
    setParams(Object.fromEntries(KEYS.flatMap((key) => (next[key] ? [[key, next[key]]] : []))));
  };
  return { query, update, clear: () => setParams({}) };
}
