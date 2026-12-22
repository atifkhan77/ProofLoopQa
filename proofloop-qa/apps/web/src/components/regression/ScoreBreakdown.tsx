import type { Contribution } from '@/lib/api/regression';
import { FACTOR_LABELS } from './regression-display';

/** One bar per component on a common scale: the track is its maximum, the fill its points. */
export default function ScoreBreakdown({ contributions }: { contributions: Contribution[] }) {
  const scale = Math.max(...contributions.map(({ max }) => max));
  return (
    <dl className="grid gap-2 text-xs">
      {contributions.map(({ factor, points, max, reason }) => (
        <div key={factor} className="grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_10rem_4.5rem_1fr] sm:items-center">
          <dt className="font-medium text-foreground">{FACTOR_LABELS[factor]}</dt>
          <dd aria-hidden="true" title={`${FACTOR_LABELS[factor]}: ${points} of ${max}`}>
            <div className="h-2 rounded-r-full bg-[#cce3fd] dark:bg-[#0e3d7e]" style={{ width: `${(max / scale) * 100}%` }}>
              <div className="h-2 rounded-r-full bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(points / max) * 100}%` }} />
            </div>
          </dd>
          <dd className="tabular-nums text-foreground">
            {points} / {max}
          </dd>
          <dd className="text-sidebar-foreground">{reason}</dd>
        </div>
      ))}
    </dl>
  );
}
