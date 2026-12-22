import { Component, Suspense, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

/** A chart that cannot be drawn (its code failed to load) must not take the report down: the table stays. */
class ChartBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <p role="alert" className="text-sm text-sidebar-foreground">The chart could not be loaded. The table holds the same figures.</p>;
  }
}

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading chart" />
  </div>
);

interface ChartFrameProps {
  title: string;
  subtitle: string;
  legend: { label: string; mark: ReactNode }[];
  height: number;
  children: ReactNode;
  table: ReactNode;
}

/** Chart with legend and its figures as a table. The chart code is loaded on demand (see charts/). */
export default function ChartFrame({ title, subtitle, legend, height, children, table }: ChartFrameProps) {
  return (
    <figure className="min-w-0 space-y-3" aria-label={title}>
      <figcaption>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="text-xs text-sidebar-foreground">{subtitle}</p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-sidebar-foreground">
          {legend.map(({ label, mark }) => (
            <li key={label} className="flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden="true">{mark}</svg> {label}
            </li>
          ))}
        </ul>
      </figcaption>
      <div className="report-keep w-full" style={{ height }}>
        <ChartBoundary>
          <Suspense fallback={<Loading />}>{children}</Suspense>
        </ChartBoundary>
      </div>
      <details className="text-sm">
        <summary className="report-screen-only cursor-pointer font-medium text-primary">Show as table</summary>
        <div className="mt-2">{table}</div>
      </details>
    </figure>
  );
}
