import type { MetricKey } from '@/lib/api/reports';
import Definition from './Definition';
import { useReport } from './report-context';

/** Names and definitions of the metrics that a section shows without a tile of their own. */
export default function DefinitionList({ metrics }: { metrics: MetricKey[] }) {
  const { definitions } = useReport().report;
  return (
    <dl className="grid grid-cols-1 gap-3 md:grid-cols-2 print:grid-cols-2">
      {metrics.map((metric) => (
        <div key={metric} className="report-keep">
          <dt className="text-xs font-semibold text-foreground">{definitions[metric].name}</dt>
          <dd><Definition metric={metric} /></dd>
        </div>
      ))}
    </dl>
  );
}
