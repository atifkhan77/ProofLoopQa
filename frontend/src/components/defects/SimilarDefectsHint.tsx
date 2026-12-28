import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Lightbulb } from 'lucide-react';
import { getSimilarDefects, type SimilarDefect } from '@/lib/api/defects';
import { STATUS_LABELS } from './defect-format';

const DEBOUNCE_MS = 400;
const MIN_TITLE_LENGTH = 4;

interface SimilarDefectsHintProps {
  projectId: string;
  title: string;
  description: string;
}

/** Possible duplicates of the draft. Never blocks the form: a failed lookup only hides the hint. */
export default function SimilarDefectsHint({ projectId, title, description }: SimilarDefectsHintProps) {
  const [matches, setMatches] = useState<SimilarDefect[]>([]);

  useEffect(() => {
    if (title.trim().length < MIN_TITLE_LENGTH) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      getSimilarDefects(projectId, { title, description }, controller.signal)
        .then(setMatches)
        .catch(() => {
          if (!controller.signal.aborted) setMatches([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, title, description]);

  return (
    <div role="status">
      {matches.length > 0 && (
        <div className="rounded-md border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-foreground">
          <p className="flex items-center font-medium">
            <Lightbulb className="mr-2 h-4 w-4 shrink-0 text-yellow-500" aria-hidden="true" />
            Possible duplicates among the active defects
          </p>
          <ul className="mt-2 space-y-1">
            {matches.map((match) => (
              <li key={match.id} className="break-words">
                {/* New tab: following the link must not discard the draft. */}
                <Link to={`/projects/${projectId}/defects?defect=${match.id}`} target="_blank" className="font-medium text-primary hover:underline">
                  {match.bugId}
                </Link>{' '}
                {match.title} <span className="text-sidebar-foreground">({STATUS_LABELS[match.status]})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
