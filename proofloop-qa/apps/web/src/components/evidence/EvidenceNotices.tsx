import { ShieldAlert } from 'lucide-react';
import type { ExecutionEvidenceDetail } from '@/lib/api/evidence';
import { skipReason } from './evidence-format';

/** Secret values can be masked in text, but not inside a picture. */
export function SecretsNotice({ evidence }: { evidence: ExecutionEvidenceDetail }) {
  if (evidence.secretsInRun === false || !evidence.artifacts.some((artifact) => artifact.available)) return null;
  return (
    <div role="note" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <p>
        {evidence.secretsInRun
          ? 'This run used secret variables. They are masked in logs and text files, but images, videos and traces may show them.'
          : 'It is not known whether this run used secret variables. Images, videos and traces may show them.'}{' '}
        Check a file before you share it.
      </p>
    </div>
  );
}

export function SkippedFiles({ evidence }: { evidence: ExecutionEvidenceDetail }) {
  const { skippedArtifacts, skippedArtifactCount } = evidence;
  if (skippedArtifactCount === 0) return null;
  const hidden = skippedArtifactCount - skippedArtifacts.length;
  return (
    <details className="rounded-lg border border-border bg-background p-3 text-sm text-foreground">
      <summary className="cursor-pointer font-medium">{skippedArtifactCount === 1 ? '1 file was not stored' : `${skippedArtifactCount} files were not stored`}</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-sidebar-foreground">
        {skippedArtifacts.map(({ name, reason }, index) => (
          <li key={index} className="break-words">{name}: {skipReason(reason)}</li>
        ))}
        {hidden > 0 && <li>and {hidden} more</li>}
      </ul>
    </details>
  );
}
