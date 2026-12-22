/**
 * Day pickers hold local calendar days ("2026-12-22"); the API takes instants with an exclusive
 * end. The end day is included, also on days with a daylight saving change.
 */
export function dayRangeToInstants(fromDay: string, toDay: string): { from?: string; to?: string } {
  const startOfDay = (day: string, offsetDays: number) => {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date + offsetDays).toISOString();
  };
  return {
    from: fromDay ? startOfDay(fromDay, 0) : undefined,
    to: toDay ? startOfDay(toDay, 1) : undefined,
  };
}
