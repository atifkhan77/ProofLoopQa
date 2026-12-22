import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SeverityCounts } from '@/lib/api/reports';
import { AXIS, SEVERITY_SERIES, TOOLTIP } from './chart-theme';

const MAX_LABEL = 20;
const shorten = (name: string) => (name.length > MAX_LABEL ? `${name.slice(0, MAX_LABEL - 1)}…` : name);

/** Horizontal stacked bars, one per row, split by severity. */
export default function SeverityChart({ rows }: { rows: (SeverityCounts & { label: string })[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" horizontal={false} />
        <XAxis type="number" allowDecimals={false} {...AXIS} />
        <YAxis type="category" dataKey="label" width={150} interval={0} tickFormatter={shorten} {...AXIS} />
        <Tooltip {...TOOLTIP} cursor={{ fill: 'var(--sidebar-accent)' }} />
        {SEVERITY_SERIES.map(({ key, label, color }) => (
          // The stroke has the card's colour: it is the gap between the segments.
          <Bar key={key} dataKey={key} name={label} stackId="severity" fill={color} stroke="var(--sidebar)" strokeWidth={2} maxBarSize={24} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
