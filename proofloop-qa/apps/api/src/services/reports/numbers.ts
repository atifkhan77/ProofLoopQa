/** Rounded down, so that 100 always means "all of them". Null when there is nothing to measure. */
export const percent = (part: number, total: number): number | null => (total === 0 ? null : Math.floor((part / total) * 100));

export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
