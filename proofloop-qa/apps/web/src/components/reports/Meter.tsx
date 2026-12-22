/** Share of a whole. Without a rate there is no bar: an empty one would read as 0%. */
export default function Meter({ rate }: { rate: number | null }) {
  if (rate === null) return null;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-sidebar-accent" aria-hidden="true">
      <div className="h-full rounded-full bg-(--viz-manual)" style={{ width: `${rate}%` }} />
    </div>
  );
}
