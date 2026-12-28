import { useEffect, useState } from 'react';
import { getAiStatus, type AiStatus } from '@/lib/api/ai';

const describe = (status: AiStatus) =>
  status.configured
    ? `AI provider: ${status.provider}, model ${status.model}`
    : 'No AI provider is configured. Drafts come from a template that applies fixed rules to the requirement text.';

/** Tells the user up front whether drafts will come from a model or from the template. */
export function ProviderStatus() {
  const [text, setText] = useState('Checking the AI provider…');

  useEffect(() => {
    let isCurrent = true;
    getAiStatus()
      .then((status) => isCurrent && setText(describe(status)))
      .catch(() => isCurrent && setText('The AI provider status is not available.'));
    return () => {
      isCurrent = false;
    };
  }, []);

  return <p role="status" className="text-sm text-sidebar-foreground">{text}</p>;
}
