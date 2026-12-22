import { z } from 'zod';
import { isCalendarDay, isTimeZone, resolvePeriod, type ReportPeriod } from '../services/reports/period';

const day = z
  .string()
  .refine((text) => isCalendarDay(text) && text >= '2000-01-01' && text < '2100-01-01', 'Use a date from 2000 to 2099 in the form YYYY-MM-DD');
const id = z.string().trim().min(1).max(100).optional();

const filterSchema = z.object({
  from: day.optional(),
  to: day.optional(),
  tz: z.string().max(64).refine(isTimeZone, 'Use an IANA time zone name such as Europe/Berlin').default('UTC'),
  moduleId: id,
  testCycleId: id,
});

export const REPORT_SECTIONS = ['summary', 'coverage', 'execution', 'defects', 'automation', 'risks'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

export interface ReportQuery {
  period: ReportPeriod;
  moduleId?: string;
  testCycleId?: string;
}

const toQuery = (now: Date) => ({ from, to, tz, moduleId, testCycleId }: z.infer<typeof filterSchema>, context: z.RefinementCtx): ReportQuery => {
  const result = resolvePeriod({ from, to, timeZone: tz }, now);
  if ('period' in result) return { period: result.period, moduleId, testCycleId };
  context.addIssue({ code: 'custom', path: [result.field], message: result.message });
  return z.NEVER;
};

export const parseReportQuery = (query: unknown, now: Date): ReportQuery => filterSchema.transform(toQuery(now)).parse(query);

export const exportSectionSchema = z.object({ section: z.enum(REPORT_SECTIONS) });
