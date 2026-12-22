import { Badge } from '@/components/ui/badge';
import type { CheckStatus } from '@/lib/api/database-sentinel';
import { STATUS_CLASS, STATUS_LABEL } from './check-display';

export default function StatusBadge({ status }: { status: CheckStatus | null }) {
  if (!status) return <Badge variant="outline">Not run yet</Badge>;
  return (
    <Badge variant="outline" className={STATUS_CLASS[status]}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
