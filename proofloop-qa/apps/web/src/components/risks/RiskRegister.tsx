import { useCallback, useState } from 'react';
import { Download, Loader2, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { exportProjectRisks, listProjectRisks, type RiskQuery } from '@/lib/api/risks';
import type { Module } from '@/lib/api/projects';
import { getApiErrorMessage } from '@/lib/api-error';
import type { RequirementOption } from './CreateRiskModal';
import ErrorAlert from './ErrorAlert';
import RiskFilters from './RiskFilters';
import RiskTable from './RiskTable';
import { useLoad } from './use-load';

const PAGE_SIZE = 25;

interface RiskRegisterProps {
  projectId: string;
  query: RiskQuery;
  page: number;
  version: number;
  modules: Module[];
  requirements: RequirementOption[];
  onQueryChange: (changes: RiskQuery) => void;
  onPageChange: (page: number) => void;
  onClear: () => void;
  onOpen: (riskId: string) => void;
}

function saveFile(content: Blob, name: string) {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function EmptyState({ isFiltered }: { isFiltered: boolean }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 px-4 text-center">
      <ShieldAlert className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
      <h2 className="text-lg font-medium text-foreground">{isFiltered ? 'No risks match these filters' : 'No risks identified'}</h2>
      <p className="mt-1 text-sm text-sidebar-foreground">
        {isFiltered ? 'Change or clear the filters to see more risks.' : 'Risks logged against requirements will appear here.'}
      </p>
    </div>
  );
}

function Pager({ page, total, onPageChange }: { page: number; total: number; onPageChange: (page: number) => void }) {
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <nav aria-label="Risk pages" className="flex items-center gap-3 text-sm text-sidebar-foreground">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </Button>
      <span>
        Page {page} of {lastPage}
      </span>
      <Button variant="outline" size="sm" disabled={page >= lastPage} onClick={() => onPageChange(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export default function RiskRegister(props: RiskRegisterProps) {
  const { projectId, query, page, version, modules, requirements, onQueryChange, onPageChange, onClear, onOpen } = props;
  const [exportError, setExportError] = useState<string | null>(null);
  const load = useCallback(
    () => listProjectRisks(projectId, query, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    [projectId, query, page],
  );
  const { data, error, isLoading } = useLoad(load, version);
  const { sort = 'score', order = 'desc', ...filters } = query;
  const isFiltered = Object.keys(filters).length > 0;

  const exportCsv = async () => {
    setExportError(null);
    try {
      saveFile(await exportProjectRisks(projectId, query), 'risk-register.csv');
    } catch (err) {
      setExportError(getApiErrorMessage(err, 'Failed to export the risks'));
    }
  };

  return (
    <div className="space-y-4">
      <RiskFilters
        query={query}
        modules={modules}
        requirementLabel={requirements.find((item) => item.id === query.requirementId)?.reqId ?? null}
        onChange={onQueryChange}
        onClear={onClear}
      />
      {exportError && <ErrorAlert message={exportError} />}
      {!!error && <ErrorAlert message={getApiErrorMessage(error, 'Failed to load risks')} />}
      {!data && isLoading && (
        <div role="status" aria-label="Loading risks" className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      )}
      {data && data.total === 0 && <EmptyState isFiltered={isFiltered} />}
      {data && data.total > 0 && (
        <div aria-busy={isLoading} className={`space-y-4 ${isLoading ? 'opacity-60' : ''}`}>
          <RiskTable risks={data.risks} sort={sort} order={order} onSort={(s, o) => onQueryChange({ sort: s, order: o })} onOpen={onOpen} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-sidebar-foreground">
              {data.total} {data.total === 1 ? 'risk' : 'risks'}
            </p>
            {(data.total > PAGE_SIZE || page > 1) && <Pager page={page} total={data.total} onPageChange={onPageChange} />}
            <Button variant="outline" size="sm" onClick={() => void exportCsv()}>
              <Download aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
