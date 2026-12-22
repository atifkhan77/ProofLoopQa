/** Shades of one hue, fewest to most risks. The dark theme runs dark to light, away from its surface. */
export const HEAT_STEPS = [
  'bg-[#cce3fd] text-[#191919] dark:bg-[#0e3d7e] dark:text-white',
  'bg-[#9dc8f7] text-[#191919] dark:bg-[#1757ac] dark:text-white',
  'bg-[#519ced] text-[#191919] dark:bg-[#519ced] dark:text-[#191919]',
  'bg-[#1b64be] text-white dark:bg-[#b6d5f8] dark:text-[#191919]',
] as const;

/** Step for a count, relative to the fullest cell; null for an empty cell. */
export function heatStep(count: number, highest: number): number | null {
  if (count <= 0) return null;
  return Math.ceil((count / highest) * HEAT_STEPS.length) - 1;
}
