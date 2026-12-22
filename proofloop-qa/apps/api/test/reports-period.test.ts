import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { addDays, dayBoundaries, daysBetween, isCalendarDay, isTimeZone, today } from '../src/services/reports/period';
import { parseReportQuery } from '../src/validations/report.validation';

const NOW = new Date('2026-03-15T20:30:00Z');
const boundaries = (from: string, days: number, timeZone: string) => dayBoundaries(from, days, timeZone).map((date) => date.toISOString());

describe('days and zones', () => {
  it.each([['UTC', '2026-03-15'], ['Asia/Karachi', '2026-03-16'], ['America/Los_Angeles', '2026-03-15']])('today_in%s_is%s', (zone, expected) => {
    expect(today(zone, NOW)).toBe(expected);
  });

  it('dayBoundaries_karachi_startAtLocalMidnight', () => {
    expect(boundaries('2026-01-01', 1, 'Asia/Karachi')).toEqual(['2025-12-31T19:00:00.000Z', '2026-01-01T19:00:00.000Z']);
  });

  it('dayBoundaries_springForward_dayHas23Hours', () => {
    expect(boundaries('2026-03-29', 1, 'Europe/Berlin')).toEqual(['2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z']);
  });

  it('dayBoundaries_midnightSkippedByClockChange_startsAtOneOClock', () => {
    // Cairo moved from 24 April 24:00 (UTC+2) straight to 25 April 01:00 (UTC+3).
    expect(boundaries('2025-04-25', 1, 'Africa/Cairo')).toEqual(['2025-04-24T22:00:00.000Z', '2025-04-25T21:00:00.000Z']);
  });

  it('dayBoundaries_midnightRepeatedByClockChange_startsAtTheFirst', () => {
    // Havana went back from 01:00 to 00:00 on 2 November: midnight happened twice.
    expect(boundaries('2025-11-02', 1, 'America/Havana')).toEqual(['2025-11-02T04:00:00.000Z', '2025-11-03T05:00:00.000Z']);
  });

  it('dayBoundaries_twoYears_areStrictlyAscending', () => {
    const times = dayBoundaries('2024-01-01', 732, 'America/New_York').map((date) => date.getTime());

    expect(times).toHaveLength(733);
    expect(times.every((time, index) => index === 0 || time > times[index - 1])).toBe(true);
  });

  it.each([['Europe/Berlin', true], ['UTC', true], ['America/Argentina/Buenos_Aires', true], ['+05:00', false], ['Mars/Base', false], ["UTC'; --", false]])(
    'isTimeZone_%s_is%s', (name, expected) => expect(isTimeZone(name)).toBe(expected));

  it.each([['2024-02-29', true], ['2026-02-29', false], ['2026-13-01', false], ['yesterday', false], ['2026-1-1', false]])(
    'isCalendarDay_%s_is%s', (text, expected) => expect(isCalendarDay(text)).toBe(expected));

  it('addDaysAndDaysBetween_acrossLeapDay_countInclusive', () => {
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(3);
  });
});

describe('parseReportQuery', () => {
  const errorsOf = (query: unknown) => {
    try {
      parseReportQuery(query, NOW);
    } catch (error) {
      if (error instanceof ZodError) return Object.keys(error.flatten().fieldErrors);
      throw error;
    }
    return [];
  };

  it('parseReportQuery_empty_isLast30DaysInUtc', () => {
    expect(parseReportQuery({}, NOW).period).toEqual({
      from: '2026-02-14', to: '2026-03-15', timeZone: 'UTC', days: 30, previousFrom: '2026-01-15', previousTo: '2026-02-13',
    });
  });

  it('parseReportQuery_366Days_isAccepted', () => {
    expect(parseReportQuery({ from: '2025-01-01', to: '2026-01-01' }, NOW).period.days).toBe(366);
  });

  it.each([
    ['367days', { from: '2025-01-01', to: '2026-01-02' }, 'to'],
    ['fromAfterTo', { from: '2026-01-02', to: '2026-01-01' }, 'from'],
    ['impossibleDate', { from: '2026-02-30' }, 'from'],
    ['unknownZone', { tz: 'Mars/Base' }, 'tz'],
    ['repeatedParameter', { to: ['2026-01-01', '2026-01-02'] }, 'to'],
  ])('parseReportQuery_%s_isRejected', (_name, query, field) => {
    expect(errorsOf(query)).toEqual([field]);
  });
});
