import { Button } from '@/components/ui/button';

interface PagerProps {
  offset: number;
  pageSize: number;
  total: number;
  onChange: (offset: number) => void;
}

/** Hidden while everything fits on one page. */
export default function Pager({ offset, pageSize, total, onChange }: PagerProps) {
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-2 text-xs text-sidebar-foreground">
      <span>
        {offset + 1}–{Math.min(offset + pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button type="button" size="xs" variant="outline" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - pageSize))}>
          Newer
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={offset + pageSize >= total} onClick={() => onChange(offset + pageSize)}>
          Older
        </Button>
      </div>
    </div>
  );
}
