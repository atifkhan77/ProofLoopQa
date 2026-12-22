import { createContext, useContext } from 'react';
import type { ProjectReportsData, ReportQuery } from '@/lib/api/reports';

export interface ReportContextValue {
  report: ProjectReportsData;
  query: ReportQuery;
}

export const ReportContext = createContext<ReportContextValue | null>(null);

export function useReport(): ReportContextValue {
  const value = useContext(ReportContext);
  if (!value) throw new Error('useReport must be used inside ReportContext');
  return value;
}
