import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { CoverageSuggestions, RequirementCoverage } from '@/lib/api/ai';
import { TECHNIQUE_LABELS } from './technique-labels';

const MAX_ROWS = 10;

interface CoveragePanelProps {
  coverage: CoverageSuggestions;
  onSelect: (requirementId: string) => void;
}

/** Requirements that have no test, or only happy path tests. */
export function CoveragePanel({ coverage, onSelect }: CoveragePanelProps) {
  const { totals, requirements } = coverage;
  const gaps = requirements.filter((requirement) => requirement.gap !== null);

  return (
    <section aria-labelledby="coverage-title" className="space-y-4 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-6">
      <div>
        <h2 id="coverage-title" className="text-base font-semibold text-foreground">Coverage suggestions</h2>
        <p className="mt-1 text-sm text-sidebar-foreground">
          {totals.requirements === 0
            ? 'This project has no requirements yet, so there is nothing to assess.'
            : `${totals.withoutTests} of ${totals.requirements} requirements have no test, ${totals.happyPathOnly} have only happy path tests. Judged by the tags, type and wording of the linked test cases.`}
        </p>
      </div>
      {totals.requirements > 0 && gaps.length === 0 && (
        <p className="text-sm text-foreground">Every requirement has a test beyond the happy path.</p>
      )}
      {gaps.length > 0 && (
        <ul className="divide-y divide-border" aria-label="Requirements with test gaps">
          {gaps.slice(0, MAX_ROWS).map((requirement) => (
            <GapRow key={requirement.id} requirement={requirement} onSelect={onSelect} />
          ))}
        </ul>
      )}
      {gaps.length > MAX_ROWS && <p className="text-sm text-sidebar-foreground">{gaps.length - MAX_ROWS} more requirements have gaps.</p>}
    </section>
  );
}

function GapRow({ requirement, onSelect }: { requirement: RequirementCoverage; onSelect: (requirementId: string) => void }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium text-foreground">
          <span className="font-mono">{requirement.reqId}</span> {requirement.title}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-sidebar-foreground">
          <Badge variant={requirement.gap === 'NO_TESTS' ? 'destructive' : 'secondary'}>
            {requirement.gap === 'NO_TESTS' ? 'No tests' : 'Happy path only'}
          </Badge>
          <span>Suggested: {requirement.suggestedTechniques.map((technique) => TECHNIQUE_LABELS[technique]).join(', ') || 'none'}</span>
        </div>
      </div>
      <Button variant="outline" size="sm" className="self-start" onClick={() => onSelect(requirement.id)} aria-label={`Select ${requirement.reqId}`}>
        Select
      </Button>
    </li>
  );
}
