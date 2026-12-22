import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ScoredTestCase, SelectedTestCase } from '@/lib/api/regression';
import { describeLastResult } from './regression-display';
import ScoreBreakdown from './ScoreBreakdown';

interface CandidateTableProps {
  label: string;
  rows: ReadonlyArray<ScoredTestCase | SelectedTestCase>;
  chosen: ReadonlySet<string>;
  onToggle: (id: string, isChosen: boolean) => void;
}

const headerClass = 'px-3 py-2 text-left text-xs font-medium text-sidebar-foreground';

export default function CandidateTable({ label, rows, chosen, onToggle }: CandidateTableProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-sidebar">
      <table aria-label={label} className="min-w-full divide-y divide-border text-sm">
        <thead className="bg-sidebar-accent">
          <tr>
            {['Use', 'Test case', 'Requirement', 'Last result', 'Score'].map((title) => (
              <th key={title} scope="col" className={headerClass}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border text-foreground">
          {rows.map((row) => {
            const isOpen = openId === row.id;
            const Chevron = isOpen ? ChevronDown : ChevronRight;
            return (
              <Fragment key={row.id}>
                <tr>
                  <td className="px-3 py-2">
                    <input type="checkbox" aria-label={`Use ${row.tcId}`} checked={chosen.has(row.id)} onChange={(event) => onToggle(row.id, event.target.checked)} />
                  </td>
                  <td className="min-w-48 px-3 py-2">
                    <span className="font-mono text-xs font-semibold">{row.tcId}</span> {row.title}
                    {'selectedFor' in row && (
                      <div className="text-xs text-sidebar-foreground">
                        {row.selectedFor === 'RISK_COVERAGE' ? 'Covers a high-risk requirement' : 'Selected by score'}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">{row.requirement ? row.requirement.reqId : 'None'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{describeLastResult(row)}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`Why ${row.tcId} scores ${row.score}`}
                      onClick={() => setOpenId(isOpen ? null : row.id)}
                      className="inline-flex items-center gap-1 rounded font-semibold tabular-nums hover:underline"
                    >
                      {row.score} <Chevron className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={5} className="bg-sidebar-accent/30 px-4 py-3">
                      <ScoreBreakdown contributions={row.contributions} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
