import type { Ratio } from '@/lib/api/dashboard';

/** Bar for a ratio whose value is written next to it, hence hidden from assistive technology. */
export default function Meter({ percent }: Pick<Ratio, 'percent'>) {
  return (
    <div aria-hidden="true" className={`h-2 overflow-hidden rounded-full ${percent === null ? 'bg-sidebar-accent' : 'bg-primary/20'}`}>
      {percent !== null && <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />}
    </div>
  );
}
