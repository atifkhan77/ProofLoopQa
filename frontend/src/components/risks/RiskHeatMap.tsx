import type { HeatMapCell } from '@/lib/api/risks';
import { HEAT_STEPS, heatStep } from './heat-scale';
import { LEVEL_LABEL } from './risk-display';

interface RiskHeatMapProps {
  cells: HeatMapCell[];
  onSelect: (probability: number, impact: number) => void;
}

const SCALE = [1, 2, 3, 4, 5];

function HeatCell({ cell, highest, onSelect }: { cell: HeatMapCell; highest: number; onSelect: RiskHeatMapProps['onSelect'] }) {
  const step = heatStep(cell.count, highest);
  const content = (
    <>
      <span className="block text-lg font-semibold tabular-nums leading-tight">{cell.count}</span>
      <span className="block text-[11px]">{LEVEL_LABEL[cell.level]}</span>
    </>
  );
  if (step === null) {
    return <div className="rounded border border-border px-1 py-2 text-center text-sidebar-foreground">{content}</div>;
  }
  const description = `Probability ${cell.probability}, impact ${cell.impact}, ${LEVEL_LABEL[cell.level]}: ${cell.count} ${cell.count === 1 ? 'risk' : 'risks'}`;
  return (
    <button
      type="button"
      title={description}
      aria-label={`${description}. Show in register`}
      onClick={() => onSelect(cell.probability, cell.impact)}
      className={`w-full rounded px-1 py-2 text-center outline-offset-2 hover:ring-2 hover:ring-foreground focus-visible:outline-2 focus-visible:outline-foreground ${HEAT_STEPS[step]}`}
    >
      {content}
    </button>
  );
}

function HeatLegend({ highest }: { highest: number }) {
  return (
    <div className="flex items-center gap-2 text-xs text-sidebar-foreground">
      <span>Fewer risks</span>
      <span className="flex gap-0.5" aria-hidden="true">
        {HEAT_STEPS.map((step) => (
          <span key={step} className={`h-3 w-6 rounded-sm ${step}`} />
        ))}
      </span>
      <span>More risks (highest: {highest})</span>
    </div>
  );
}

/** Shade shows how many risks a cell holds; the level is written in every cell. */
export default function RiskHeatMap({ cells, onSelect }: RiskHeatMapProps) {
  const highest = Math.max(...cells.map((cell) => cell.count));
  const cellAt = (probability: number, impact: number) =>
    cells.find((cell) => cell.probability === probability && cell.impact === impact);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[310px] table-fixed border-separate border-spacing-0.5 text-xs">
          <caption className="mb-2 text-left text-sm text-sidebar-foreground">
            Risks that are not closed, by inherent probability (rows) and impact (columns). Select a cell to list its risks.
          </caption>
          <thead>
            <tr>
              <td className="w-9" />
              {SCALE.map((impact) => (
                <th key={impact} scope="col" className="py-1 font-medium text-sidebar-foreground">
                  <abbr title={`Impact ${impact}`} className="no-underline">
                    I:{impact}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...SCALE].reverse().map((probability) => (
              <tr key={probability}>
                <th scope="row" className="font-medium text-sidebar-foreground">
                  <abbr title={`Probability ${probability}`} className="no-underline">
                    P:{probability}
                  </abbr>
                </th>
                {SCALE.map((impact) => {
                  const cell = cellAt(probability, impact);
                  return <td key={impact}>{cell && <HeatCell cell={cell} highest={highest} onSelect={onSelect} />}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <HeatLegend highest={highest} />
    </div>
  );
}
