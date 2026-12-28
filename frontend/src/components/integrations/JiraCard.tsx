import { useState, type FormEvent } from 'react';
import { Link2 } from 'lucide-react';
import { testJiraIntegration, upsertJiraIntegration, type Integration } from '@/lib/api/integrations';
import IntegrationCard from './IntegrationCard';
import TextField from './TextField';
import { useIntegrationActions } from './use-integration-actions';

const FORM_ID = 'jira-form';

interface JiraCardProps {
  projectId: string;
  integration: Integration | null;
  canManage: boolean;
  onChange: (integration: Integration | null) => void;
}

const toForm = (integration: Integration | null) => ({
  jiraHost: integration?.jiraHost ?? '',
  jiraEmail: integration?.jiraEmail ?? '',
  jiraApiToken: '', // never sent back by the API
  jiraProjectKey: integration?.jiraProjectKey ?? '',
  jiraIssueType: integration?.jiraIssueType ?? 'Bug',
});
type JiraForm = ReturnType<typeof toForm>;

const trimmed = (form: JiraForm): JiraForm => ({
  jiraHost: form.jiraHost.trim(),
  jiraEmail: form.jiraEmail.trim(),
  jiraApiToken: form.jiraApiToken.trim(),
  jiraProjectKey: form.jiraProjectKey.trim().toUpperCase(),
  jiraIssueType: form.jiraIssueType.trim() || 'Bug',
});

export default function JiraCard({ projectId, integration, canManage, onChange }: JiraCardProps) {
  const [form, setForm] = useState(() => toForm(integration));
  const hasToken = !!integration?.hasJiraApiToken;
  const set = (field: keyof JiraForm) => (value: string) => setForm((current) => ({ ...current, [field]: value }));

  const resetForm = (next: Integration | null) => setForm(toForm(next));
  const actions = useIntegrationActions({ projectId, kind: 'jira', label: 'Jira', onChange, resetForm });

  const save = (event: FormEvent) => {
    event.preventDefault();
    void actions.save(() => upsertJiraIntegration(projectId, { enabled: integration?.enabled ?? true, ...trimmed(form) }));
  };
  const test = () => {
    const { jiraHost, jiraEmail, jiraApiToken, jiraProjectKey } = trimmed(form);
    void actions.test(() => testJiraIntegration(projectId, { jiraHost, jiraEmail, jiraApiToken, jiraProjectKey }));
  };
  const canTest = !!form.jiraHost && !!form.jiraEmail && !!form.jiraProjectKey && (hasToken || !!form.jiraApiToken);

  return (
    <IntegrationCard
      label="Jira"
      title="Jira 2-Way Sync"
      subtitle="Create issues for defects and read their status back"
      icon={Link2}
      integration={integration}
      canManage={canManage}
      actions={actions}
      formId={FORM_ID}
      testLabel="Test Connection"
      canTest={canTest}
      onTest={test}
      deleteDescription="The stored credentials are removed. Defects keep their ticket IDs, but are no longer synchronized."
    >
      <p className="mb-4 text-xs leading-relaxed text-sidebar-foreground">
        While enabled, each new defect creates an issue in Jira. The issue key is stored with the defect.
      </p>
      <form id={FORM_ID} onSubmit={save} className="space-y-4">
        <TextField id="jira-host" label="Jira Host URL" type="url" required disabled={!canManage} placeholder="https://your-domain.atlassian.net" value={form.jiraHost} onChange={set('jiraHost')} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField id="jira-email" label="Jira User Email" type="email" required disabled={!canManage} placeholder="bot@company.com" value={form.jiraEmail} onChange={set('jiraEmail')} />
          <TextField
            id="jira-token"
            label="API Token"
            type="password"
            required={!hasToken}
            disabled={!canManage}
            placeholder={hasToken ? '•••••••• (unchanged)' : 'Enter API token'}
            hint={canManage ? 'Stored encrypted. Enter it again when you change the host.' : undefined}
            value={form.jiraApiToken}
            onChange={set('jiraApiToken')}
          />
          <TextField id="jira-project-key" label="Jira Project Key" required disabled={!canManage} placeholder="PROJ" value={form.jiraProjectKey} onChange={(value) => set('jiraProjectKey')(value.toUpperCase())} />
          <TextField id="jira-issue-type" label="Issue Type" disabled={!canManage} placeholder="Bug" value={form.jiraIssueType} onChange={set('jiraIssueType')} />
        </div>
      </form>
    </IntegrationCard>
  );
}
