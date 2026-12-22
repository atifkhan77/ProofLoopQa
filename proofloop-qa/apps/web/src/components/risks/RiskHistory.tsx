import type { RiskHistoryEntry } from '@/lib/api/risks';

const ACTION_LABEL: Record<string, string> = {
  'risk.created': 'Created',
  'risk.updated': 'Edited',
  'risk.status_changed': 'Status changed',
};

const FIELD_LABEL: Record<string, string> = {
  riskScore: 'score',
  residualProbability: 'residual probability',
  residualImpact: 'residual impact',
};

const show = (value: unknown) => (value === null || value === undefined || value === '' ? 'empty' : String(value));

export default function RiskHistory({ entries }: { entries: RiskHistoryEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-sidebar-foreground">No recorded changes. Changes made before history was introduced are not listed.</p>;
  }
  return (
    <ol className="space-y-3" aria-label="Change history">
      {entries.map((entry) => (
        <li key={entry.id} className="border-l-2 border-border pl-3 text-sm">
          <p className="text-foreground">
            <span className="font-medium">{ACTION_LABEL[entry.action] ?? entry.action}</span> by {entry.user.firstName}{' '}
            {entry.user.lastName},{' '}
            <time dateTime={entry.createdAt} className="text-sidebar-foreground">
              {new Date(entry.createdAt).toLocaleString()}
            </time>
          </p>
          {Object.entries(entry.details?.changes ?? {}).map(([field, { from, to }]) => (
            <p key={field} className="break-words text-xs text-sidebar-foreground">
              {FIELD_LABEL[field] ?? field}: {show(from)} → {show(to)}
            </p>
          ))}
        </li>
      ))}
    </ol>
  );
}
