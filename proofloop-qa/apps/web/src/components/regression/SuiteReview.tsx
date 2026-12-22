import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import CreateTestCycleModal from '@/components/test-cycles/CreateTestCycleModal';
import { Button } from '@/components/ui/button';
import type { RequirementRisk, SuiteProposal } from '@/lib/api/regression';
import CandidateTable from './CandidateTable';
import { describeCoverage, reviewCoverage } from './regression-display';

function Uncovered({ title, requirements }: { title: string; requirements: RequirementRisk[] }) {
  if (requirements.length === 0) return null;
  return (
    <div className="text-sm text-foreground">
      <p className="font-medium">
        {title} ({requirements.length})
      </p>
      <ul className="max-h-40 list-inside list-disc overflow-y-auto text-xs text-sidebar-foreground">
        {requirements.map(({ id, reqId, title: name, riskScore }) => (
          <li key={id}>
            {reqId}: {name} (risk {riskScore} of 25)
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SuiteReviewProps {
  projectId: string;
  proposal: SuiteProposal;
  canCreate: boolean;
}

/** Mount with a new key per proposal: the ticks start from its selection. */
export default function SuiteReview({ projectId, proposal, canCreate }: SuiteReviewProps) {
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(proposal.selected.map(({ id }) => id)));
  const [isCreating, setIsCreating] = useState(false);
  const { coverage, alternatives, notSelectedCount } = proposal;

  const toggle = (id: string, isChosen: boolean) => {
    const next = new Set(chosen);
    if (isChosen) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  if (proposal.totalTestCases === 0) {
    return <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-sidebar-foreground">This project has no test cases to select from.</p>;
  }

  return (
    <section aria-label="Proposed suite" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-sidebar p-4">
        <div className="min-w-0 space-y-2">
          <p role="status" className="text-sm font-semibold text-foreground">
            {chosen.size} of {proposal.totalTestCases} test cases selected. {describeCoverage(reviewCoverage(proposal, chosen))}
          </p>
          <p className="text-xs text-sidebar-foreground">
            Scores go up to {proposal.maxScore}.
            {proposal.neverRunCount > 0 &&
              ` ${proposal.neverRunCount} test case${proposal.neverRunCount === 1 ? ' has' : 's have'} never been run and ${proposal.neverRunCount === 1 ? 'is' : 'are'} not counted as passing.`}
          </p>
          <Uncovered title="High-risk requirements without a test case" requirements={coverage.withoutTestCase} />
          <Uncovered title="High-risk requirements left out by the proposed budget" requirements={coverage.overBudget} />
        </div>
        {canCreate && (
          <Button disabled={chosen.size === 0} onClick={() => setIsCreating(true)}>
            <Plus aria-hidden="true" /> Create cycle from {chosen.size} test cases
          </Button>
        )}
      </div>

      <CandidateTable label="Proposed test cases" rows={proposal.selected} chosen={chosen} onToggle={toggle} />

      {alternatives.length > 0 && (
        <details className="space-y-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            Not proposed: {notSelectedCount}
            {notSelectedCount > alternatives.length && ` (the ${alternatives.length} with the highest scores are listed)`}
          </summary>
          <CandidateTable label="Test cases not proposed" rows={alternatives} chosen={chosen} onToggle={toggle} />
        </details>
      )}

      {isCreating && (
        <CreateTestCycleModal
          projectId={projectId}
          initialTestCaseIds={[...chosen]}
          initialName={`Regression suite ${new Date().toLocaleDateString()}`}
          onClose={() => setIsCreating(false)}
          onSuccess={(cycle) => void navigate(`/test-cycles/${cycle.id}`)}
        />
      )}
    </section>
  );
}
