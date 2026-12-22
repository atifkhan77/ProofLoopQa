import type { RequirementExposure } from '@/lib/api/risks';
import LevelBadge from './LevelBadge';

interface ExposureTableProps {
  rows: RequirementExposure[];
  onSelect: (requirementId: string) => void;
}

const headerClass = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-sidebar-foreground';

function testState({ testCases, failingTestCases }: RequirementExposure): string {
  if (testCases === 0) return 'No test case';
  return failingTestCases > 0 ? `${failingTestCases} of ${testCases} failing` : `${testCases} linked, none failing`;
}

export default function ExposureTable({ rows, onSelect }: ExposureTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-sidebar">
      <table aria-label="Requirements by risk exposure" className="min-w-full divide-y divide-border text-sm">
        <thead className="bg-sidebar-accent">
          <tr>
            {['Rank', 'Requirement', 'Exposure', 'Risks', 'Highest', 'Tests'].map((label) => (
              <th key={label} scope="col" className={headerClass}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border text-foreground">
          {rows.map((row, index) => (
            <tr key={row.requirementId}>
              <td className="px-4 py-3 tabular-nums">{index + 1}</td>
              <td className="px-4 py-3">
                <button type="button" onClick={() => onSelect(row.requirementId)} className="text-left font-medium underline-offset-4 hover:underline">
                  {row.reqId}: {row.title}
                </button>
                <div className="text-xs text-sidebar-foreground">{row.module.name}</div>
              </td>
              <td className="px-4 py-3 font-semibold tabular-nums">{row.exposure}</td>
              <td className="px-4 py-3 tabular-nums">{row.activeRisks}</td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                <LevelBadge level={row.highestLevel} /> {row.highestScore}
              </td>
              <td className="whitespace-nowrap px-4 py-3">{testState(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
