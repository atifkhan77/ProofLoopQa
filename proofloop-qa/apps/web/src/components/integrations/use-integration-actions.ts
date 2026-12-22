import { useState } from 'react';
import { deleteIntegration, setIntegrationEnabled, type Integration, type IntegrationKind } from '@/lib/api/integrations';
import { getApiErrorMessage } from '@/lib/api-error';
import type { NoticeContent } from './Notice';

type Action = 'save' | 'test' | 'toggle';

interface Options {
  projectId: string;
  kind: IntegrationKind;
  label: string;
  onChange: (integration: Integration | null) => void;
  /** Shows the stored values after a save or a delete. Not after a toggle: it would drop unsaved input. */
  resetForm: (integration: Integration | null) => void;
}

/** State shared by the integration cards: one action at a time, with its result as a notice. */
export function useIntegrationActions({ projectId, kind, label, onChange, resetForm }: Options) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [notice, setNotice] = useState<NoticeContent | null>(null);

  const run = async (action: Action, work: () => Promise<string>, fallback: string) => {
    setBusy(action);
    setNotice(null);
    try {
      setNotice({ success: true, message: await work() });
    } catch (error) {
      setNotice({ success: false, message: getApiErrorMessage(error, fallback) });
    } finally {
      setBusy(null);
    }
  };

  const save = (request: () => Promise<Integration>) =>
    run('save', async () => {
      const saved = await request();
      resetForm(saved);
      onChange(saved);
      return `${label} integration saved successfully`;
    }, `Failed to save ${label} integration`);

  const test = (request: () => Promise<{ message: string }>) =>
    run('test', async () => (await request()).message, `${label} connection failed`);

  const toggle = (enabled: boolean) =>
    run('toggle', async () => {
      onChange(await setIntegrationEnabled(projectId, kind, enabled));
      return `${label} integration ${enabled ? 'enabled' : 'disabled'}`;
    }, `Failed to change the ${label} integration`);

  /** Errors are shown by the confirmation dialog. */
  const remove = async () => {
    await deleteIntegration(projectId, kind);
    resetForm(null);
    onChange(null);
    setNotice({ success: true, message: `${label} integration deleted` });
  };

  return { busy, notice, save, test, toggle, remove };
}
