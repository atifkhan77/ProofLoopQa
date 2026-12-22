import { useState, type FormEvent } from 'react';
import { BellRing } from 'lucide-react';
import { testSlackIntegration, upsertSlackIntegration, type Integration } from '@/lib/api/integrations';
import IntegrationCard from './IntegrationCard';
import TextField from './TextField';
import { useIntegrationActions } from './use-integration-actions';

const FORM_ID = 'slack-form';

interface SlackCardProps {
  projectId: string;
  integration: Integration | null;
  canManage: boolean;
  onChange: (integration: Integration | null) => void;
}

/** A mask instead of a URL means that the stored value cannot be shown; blank keeps it. */
const editableUrl = (integration: Integration | null) =>
  integration?.webhookUrl?.startsWith('http') ? integration.webhookUrl : '';

export default function SlackCard({ projectId, integration, canManage, onChange }: SlackCardProps) {
  const [webhookUrl, setWebhookUrl] = useState(editableUrl(integration));
  const [channel, setChannel] = useState(integration?.channel ?? '');
  const isStored = !!integration?.hasWebhookUrl;

  const resetForm = (next: Integration | null) => {
    setWebhookUrl(editableUrl(next));
    setChannel(next?.channel ?? '');
  };
  const actions = useIntegrationActions({ projectId, kind: 'slack', label: 'Slack', onChange, resetForm });

  const save = (event: FormEvent) => {
    event.preventDefault();
    void actions.save(() =>
      upsertSlackIntegration(projectId, { enabled: integration?.enabled ?? true, webhookUrl: webhookUrl.trim(), channel: channel.trim() || null }),
    );
  };

  return (
    <IntegrationCard
      label="Slack"
      title="Slack Incoming Webhooks"
      subtitle="Automated team notifications for critical QA events"
      icon={BellRing}
      integration={integration}
      canManage={canManage}
      actions={actions}
      formId={FORM_ID}
      testLabel="Test Webhook"
      canTest={isStored || webhookUrl.trim() !== ''}
      onTest={() => void actions.test(() => testSlackIntegration(projectId, { webhookUrl: webhookUrl.trim() }))}
      deleteDescription="The stored webhook URL is removed and this project sends no more Slack messages."
    >
      <p className="mb-4 text-xs leading-relaxed text-sidebar-foreground">
        A message is sent when an automation run fails and when a critical defect is reported.
      </p>
      <form id={FORM_ID} onSubmit={save} className="space-y-4">
        <TextField
          id="slack-webhook-url"
          label="Webhook URL"
          type="url"
          required={!isStored}
          disabled={!canManage}
          placeholder={isStored ? 'Stored, not shown' : 'https://hooks.slack.com/services/...'}
          hint={canManage ? 'Stored encrypted. Leave blank to keep the stored URL.' : undefined}
          value={webhookUrl}
          onChange={setWebhookUrl}
        />
        <TextField id="slack-channel" label="Channel Name (Optional)" disabled={!canManage} placeholder="#qa-alerts" value={channel} onChange={setChannel} />
      </form>
    </IntegrationCard>
  );
}
