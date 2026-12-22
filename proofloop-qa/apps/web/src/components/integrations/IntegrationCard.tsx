import { useState, type ReactNode } from 'react';
import { Loader2, Power, Send, Trash2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { Integration } from '@/lib/api/integrations';
import Notice from './Notice';
import type { useIntegrationActions } from './use-integration-actions';

interface IntegrationCardProps {
  label: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  integration: Integration | null;
  canManage: boolean;
  actions: ReturnType<typeof useIntegrationActions>;
  formId: string;
  testLabel: string;
  canTest: boolean;
  onTest: () => void;
  deleteDescription: string;
  children: ReactNode;
}

function StatusBadge({ integration }: { integration: Integration | null }) {
  const text = integration ? (integration.enabled ? 'Enabled' : 'Disabled') : 'Not configured';
  const tone = integration?.enabled
    ? 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400'
    : 'border-border bg-sidebar-accent text-sidebar-foreground';
  return <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${tone}`}>{text}</span>;
}

export default function IntegrationCard(props: IntegrationCardProps) {
  const { label, title, subtitle, icon: Icon, integration, canManage, actions, formId, children } = props;
  const [isDeleting, setIsDeleting] = useState(false);
  const isBusy = actions.busy !== null;
  const titleId = `${formId}-title`;

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-5 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-foreground">{title}</h2>
            <p className="text-xs text-sidebar-foreground">{subtitle}</p>
          </div>
        </div>
        <StatusBadge integration={integration} />
      </div>

      <div className="flex-1">{children}</div>
      <Notice notice={actions.notice} />

      {canManage && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" size="sm" disabled={isBusy || !props.canTest} onClick={props.onTest}>
            {actions.busy === 'test' ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
            {props.testLabel}
          </Button>
          {integration && (
            <>
              <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => void actions.toggle(!integration.enabled)}>
                <Power aria-hidden="true" /> {integration.enabled ? 'Disable' : 'Enable'} {label}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => setIsDeleting(true)}>
                <Trash2 aria-hidden="true" /> Delete {label}
              </Button>
            </>
          )}
          <Button type="submit" form={formId} size="sm" className="ml-auto" disabled={isBusy}>
            {actions.busy === 'save' && <Loader2 className="animate-spin" aria-hidden="true" />}
            Save {label} Settings
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={isDeleting}
        title={`Delete the ${label} integration`}
        description={props.deleteDescription}
        onClose={() => setIsDeleting(false)}
        onConfirm={actions.remove}
      />
    </section>
  );
}
