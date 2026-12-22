import type { ExecutionSource } from '@/lib/api/reports';
import { SOURCE_COLORS } from './chart-theme';

const SHAPES: Record<ExecutionSource, string> = {
  manual: 'M-4,0a4,4 0 1,0 8,0a4,4 0 1,0 -8,0',
  automation: 'M-4,-4h8v8h-8z',
  apiCollection: 'M0,-5L5,4H-5z',
  apiAdhoc: 'M0,-5.5L5.5,0L0,5.5L-5.5,0z',
};

/** Colour and shape both identify a source. */
export default function SourceMarker({ source, x = 0, y = 0 }: { source: ExecutionSource; x?: number; y?: number }) {
  return <path d={SHAPES[source]} transform={`translate(${x},${y})`} fill={SOURCE_COLORS[source]} stroke="var(--sidebar)" strokeWidth={1} />;
}
