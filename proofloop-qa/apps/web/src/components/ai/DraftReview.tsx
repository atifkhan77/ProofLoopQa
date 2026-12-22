import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { saveTestCaseDrafts, type GenerateTestCasesResponse } from '@/lib/api/ai';
import type { TestCase } from '@/lib/api/test-cases';
import { getApiErrorMessage } from '@/lib/api-error';
import { DraftCard } from './DraftCard';
import { draftProblem, toContent, toEditable, type EditableDraft } from './draft-model';
import { sourceLabel } from './technique-labels';

interface DraftReviewProps {
  result: GenerateTestCasesResponse;
  onSaved: (testCases: TestCase[]) => void;
}

/** Review step: nothing is stored until the user saves the selected drafts. Mount with a new key per result. */
export function DraftReview({ result, onSaved }: DraftReviewProps) {
  const [drafts, setDrafts] = useState(() => result.drafts.map(toEditable));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = drafts.filter((draft) => draft.isSelected);
  const canSave = selected.length > 0 && selected.every((draft) => draftProblem(draft) === null) && !isSaving;
  const change = (key: string, update: Partial<EditableDraft>) =>
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...update } : draft)));

  const save = async () => {
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await saveTestCaseDrafts(result.requirementId, result.source, selected.map(toContent)));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the drafts'));
      setIsSaving(false);
    }
  };

  return (
    <section aria-labelledby="draft-review-title" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="draft-review-title" className="text-lg font-semibold text-foreground">Drafts for {result.reqId}</h2>
        <Badge variant={result.source === 'AI' ? 'default' : 'secondary'}>{sourceLabel(result.source, result.model)}</Badge>
      </div>
      <p className="text-sm text-sidebar-foreground">
        {result.source === 'AI'
          ? 'Written by a language model and possibly wrong. Check every draft against the requirement before saving.'
          : 'Derived from the requirement text by fixed rules, without AI. Complete the open points before saving.'}
      </p>
      {result.warning && <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">{result.warning}</p>}

      <ul className="space-y-4">
        {drafts.map((draft, index) => (
          <DraftCard key={draft.key} draft={draft} number={index + 1} onChange={(update) => change(draft.key, update)} />
        ))}
      </ul>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-sidebar-foreground">{selected.length} of {drafts.length} selected</span>
        <Button onClick={() => void save()} disabled={!canSave}>
          {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save selected drafts
        </Button>
      </div>
    </section>
  );
}
