import { Link, useNavigate } from 'react-router';
import { Copy, Lightbulb, Pencil, PlayCircle, Trash2 } from 'lucide-react';
import { stepCount, type DesignHint, type TestCase } from '@/lib/api/test-cases';
import { Button } from '@/components/ui/button';
import { automationClass, plural, upperLabel } from './labels';

const headClass = 'px-4 py-3 text-left text-xs font-medium uppercase text-sidebar-foreground';
const badgeClass = 'inline-flex w-fit items-center rounded-sm px-2 py-0.5 text-xs font-medium';

export interface RowActions {
  onEdit: (testCase: TestCase) => void;
  onDuplicate: (testCase: TestCase) => void;
  onDelete: (testCase: TestCase) => void;
}

interface TestCaseTableProps {
  testCases: TestCase[];
  hints: ReadonlyMap<string, DesignHint[]>;
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
  /** Omitted for read-only users: no selection and no row buttons. */
  actions?: RowActions;
}

export default function TestCaseTable({ testCases, hints, selected, onSelect, actions }: TestCaseTableProps) {
  const navigate = useNavigate();
  const allSelected = testCases.every(({ id }) => selected.has(id));

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onSelect(next);
  };

  return (
    // relative: sr-only headers must be laid out inside this scroll container (DEF-11).
    <div className="relative overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm">
      <table className="min-w-full divide-y divide-border">
        <thead className="bg-sidebar-accent">
          <tr>
            <th scope="col" className={headClass}>
              <span className="flex items-center gap-3">
                {actions && (
                  <input
                    type="checkbox"
                    aria-label="Select all test cases on this page"
                    checked={allSelected}
                    ref={(box) => {
                      if (box) box.indeterminate = selected.size > 0 && !allSelected;
                    }}
                    onChange={() => onSelect(new Set(allSelected ? [] : testCases.map(({ id }) => id)))}
                    className="h-4 w-4"
                  />
                )}
                ID &amp; Title
              </span>
            </th>
            <th scope="col" className={headClass}>Type &amp; Status</th>
            <th scope="col" className={headClass}>Requirement</th>
            <th scope="col" className={`${headClass} text-center`}>Steps</th>
            <th scope="col" className={headClass}>Priority</th>
            {actions && <th scope="col" className={headClass}><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-sidebar">
          {testCases.map((tc) => (
            <tr key={tc.id} onClick={() => navigate(`/test-cases/${tc.id}`)} className="cursor-pointer transition-colors hover:bg-sidebar-accent/50">
              <td className="px-4 py-4">
                <div className="flex items-start gap-3">
                  {actions && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${tc.tcId}`}
                      checked={selected.has(tc.id)}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => toggle(tc.id)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                  )}
                  <TitleCell testCase={tc} hintCount={hints.get(tc.id)?.length ?? 0} />
                </div>
              </td>
              <td className="px-4 py-4">
                <div className="flex flex-col gap-1">
                  <span className={`${badgeClass} bg-sidebar-accent text-sidebar-foreground`}>{upperLabel(tc.testType)}</span>
                  <span className={`${badgeClass} ${automationClass(tc.automationStatus)}`}>
                    {tc.automationStatus === 'AUTOMATED' && <PlayCircle className="mr-1 h-3 w-3" aria-hidden="true" />}
                    {upperLabel(tc.automationStatus)}
                  </span>
                </div>
              </td>
              <td className="px-4 py-4">
                {tc.requirement ? (
                  <div>
                    <div className="text-sm text-foreground">{tc.requirement.reqId}</div>
                    <div className="max-w-[200px] truncate text-xs text-sidebar-foreground">{tc.requirement.title}</div>
                  </div>
                ) : (
                  <span className="text-xs italic text-sidebar-foreground">Standalone</span>
                )}
              </td>
              <td className="px-4 py-4 text-center text-sm font-medium text-sidebar-foreground">{stepCount(tc)}</td>
              <td className="px-4 py-4 text-sm text-foreground">{upperLabel(tc.priority)}</td>
              {actions && (
                <td className="px-4 py-4" onClick={(event) => event.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${tc.tcId}`} title="Edit" onClick={() => actions.onEdit(tc)}><Pencil /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Duplicate ${tc.tcId}`} title="Duplicate" onClick={() => actions.onDuplicate(tc)}><Copy /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${tc.tcId}`} title="Delete" onClick={() => actions.onDelete(tc)}><Trash2 /></Button>
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TitleCell({ testCase, hintCount }: { testCase: TestCase; hintCount: number }) {
  return (
    <div className="min-w-0">
      <Link to={`/test-cases/${testCase.id}`} onClick={(event) => event.stopPropagation()} className="text-sm font-bold text-primary hover:underline">
        {testCase.tcId}
      </Link>
      <div className="max-w-sm truncate text-sm text-sidebar-foreground" title={testCase.title}>{testCase.title}</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {testCase.tags.map((tag) => (
          <span key={tag} className="rounded-full border border-border px-2 text-xs text-sidebar-foreground">{tag}</span>
        ))}
        {hintCount > 0 && (
          <span className="inline-flex items-center gap-1 text-xs text-sidebar-foreground">
            <Lightbulb className="h-3 w-3" aria-hidden="true" /> {plural(hintCount, 'hint')}
          </span>
        )}
      </div>
    </div>
  );
}
