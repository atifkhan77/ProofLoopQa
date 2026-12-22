import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ExecutionBucket, ExecutionSource } from '@/lib/api/reports';
import { formatRange, formatShortDay } from '../report-dates';
import { SOURCE_LABELS } from '../report-format';
import { AXIS, SOURCE_COLORS, TOOLTIP } from './chart-theme';
import SourceMarker from './SourceMarker';

interface PassedShareChartProps {
  buckets: ExecutionBucket[];
  sources: ExecutionSource[];
}

/** Days without results leave a gap: a line across them would suggest results that do not exist. */
export default function PassedShareChart({ buckets, sources }: PassedShareChartProps) {
  const rangeOf = (from: unknown) => {
    const bucket = buckets.find((item) => item.from === from);
    return bucket ? formatRange(bucket.from, bucket.to) : '';
  };
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={buckets} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="from" tickFormatter={formatShortDay} minTickGap={24} {...AXIS} />
        <YAxis domain={[0, 100]} unit="%" {...AXIS} axisLine={false} />
        <Tooltip {...TOOLTIP} formatter={(value) => `${String(value)}%`} labelFormatter={rangeOf} />
        {sources.map((source) => (
          <Line
            key={source}
            dataKey={(bucket: ExecutionBucket) => bucket.sources[source]?.passRate ?? null}
            name={SOURCE_LABELS[source]}
            stroke={SOURCE_COLORS[source]}
            strokeWidth={2}
            dot={({ key, cx, cy, value }) =>
              value === null || value === undefined ? <g key={key} /> : <SourceMarker key={key} source={source} x={Number(cx)} y={Number(cy)} />
            }
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
