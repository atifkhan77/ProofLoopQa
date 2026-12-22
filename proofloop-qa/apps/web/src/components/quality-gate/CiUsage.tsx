import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getVerdictUrl } from '@/lib/api/quality-gate';
import { curlSnippet, githubActionsSnippet } from './ci-snippets';

function Snippet({ title, code }: { title: string; code: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState('copied');
    } catch {
      // No clipboard permission, or a page without HTTPS.
      setCopyState('failed');
    }
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <Button size="sm" variant="outline" aria-label={`Copy ${title} example`} onClick={() => void copy()}>
          {copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copyState === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre tabIndex={0} aria-label={`${title} example`} className="overflow-x-auto rounded-md border border-border bg-background p-3 text-xs text-foreground">
        <code>{code}</code>
      </pre>
      <p role="status" className="text-xs text-red-700 dark:text-red-400">
        {copyState === 'failed' ? 'Copying was blocked by the browser. Select the text and copy it.' : ''}
      </p>
    </div>
  );
}

export default function CiUsage({ projectId }: { projectId: string }) {
  const url = getVerdictUrl(projectId);
  return (
    <section aria-labelledby="gate-ci-title" className="space-y-4 rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <div>
        <h2 id="gate-ci-title" className="text-lg font-bold text-foreground">
          Use in CI
        </h2>
        <p className="mt-1 text-sm text-sidebar-foreground">
          Create an API token with the Viewer role in{' '}
          <Link to="/settings?tab=api-tokens" className="font-medium text-foreground underline underline-offset-4">
            Settings
          </Link>{' '}
          and store it as the secret <code>PROOFLOOP_TOKEN</code>. The job fails unless the verdict is GO.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Snippet title="curl" code={curlSnippet(url)} />
        <Snippet title="GitHub Actions" code={githubActionsSnippet(url)} />
      </div>
    </section>
  );
}
