/**
 * The one rule for rates and coverage, so that every page and the release gate agree. Rounded down:
 * 100 always means "all of them", and a rate never reaches a minimum by rounding. Null when there is
 * nothing to measure. Multiplying first keeps 29 of 100 at 29; 29 / 100 * 100 is 28.999… in binary.
 */
export const percent = (part: number, total: number): number | null => (total === 0 ? null : Math.floor((part * 100) / total));
