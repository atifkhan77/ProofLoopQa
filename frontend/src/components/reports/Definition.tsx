import type { MetricKey } from '@/lib/api/reports';
import { useReport } from './report-context';

/** The metric's definition as the API computes it. */
export default function Definition({ metric }: { metric: MetricKey }) {
  const { name, text } = useReport().report.definitions[metric];
  return (
    <details data-definition className="text-xs text-sidebar-foreground">
      <summary className="cursor-pointer font-medium text-foreground underline decoration-dotted underline-offset-4">
        How it is calculated<span className="sr-only">: {name}</span>
      </summary>
      <p className="mt-1">{text}</p>
    </details>
  );
}
