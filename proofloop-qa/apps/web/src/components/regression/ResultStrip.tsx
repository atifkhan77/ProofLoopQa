import type { HistoryPoint } from '@/lib/api/regression';

const describe = ({ status, label, at, retried }: HistoryPoint) =>
  `${label}: ${status === 'PASSED' ? 'passed' : 'failed'}${retried ? ' on retry' : ''}, ${new Date(at).toLocaleDateString()}`;

/** Result sequence, oldest first. The letter carries the result, the fill only repeats it. */
export default function ResultStrip({ points }: { points: HistoryPoint[] }) {
  return (
    <ol aria-label="Results, oldest first" className="flex flex-wrap gap-0.5">
      {points.map((point, index) => (
        <li
          key={index}
          title={describe(point)}
          aria-label={describe(point)}
          className={`flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold ${
            point.status === 'FAILED' ? 'bg-[#dc3c3d] text-white' : 'bg-sidebar-accent text-foreground'
          }`}
        >
          {point.status === 'FAILED' ? 'F' : 'P'}
        </li>
      ))}
    </ol>
  );
}
