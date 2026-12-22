import { useCallback, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildDatabaseCheck, getDatabaseSchema, type CheckInput, type CheckTemplate, type SchemaTable } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { inputClass, labelClass } from './check-display';
import FormDialog from './FormDialog';
import { EmptyState, Loading, Notice } from './Notice';
import { useLoad } from './use-load';

type Kind = CheckTemplate['kind'];

const KIND_LABEL: Record<Kind, string> = {
  ORPHANED_ROWS: 'Orphaned rows: a reference without its parent',
  DUPLICATES: 'Duplicates: the same values more than once',
  MISSING_VALUES: 'Missing values: a required column is NULL',
};

interface CheckBuilderDialogProps {
  environmentId: string;
  onBuilt: (check: Partial<CheckInput>) => void;
  onClose: () => void;
}

export default function CheckBuilderDialog({ environmentId, onBuilt, onClose }: CheckBuilderDialogProps) {
  const load = useCallback(() => getDatabaseSchema(environmentId), [environmentId]);
  const { data, error } = useLoad(load);

  return (
    <FormDialog title="Build a check" description="Choose what to look for. You can review the query before saving." onClose={onClose}>
      {error !== null && <Notice tone="error">{getApiErrorMessage(error, 'Failed to read the schema')}</Notice>}
      {!data && error === null && <Loading label="Reading the schema..." />}
      {data?.tables.length === 0 && <EmptyState>The connection’s user cannot see any tables.</EmptyState>}
      {data && data.tables.length > 0 && <BuilderForm environmentId={environmentId} tables={data.tables} onBuilt={onBuilt} onClose={onClose} />}
    </FormDialog>
  );
}

function BuilderForm({ environmentId, tables, onBuilt, onClose }: CheckBuilderDialogProps & { tables: SchemaTable[] }) {
  const [kind, setKind] = useState<Kind>('ORPHANED_ROWS');
  const [tableIndex, setTableIndex] = useState(0);
  const [columns, setColumns] = useState<string[]>([]);
  const [parentIndex, setParentIndex] = useState(0);
  const [parentColumn, setParentColumn] = useState('');
  const [isBuilding, setIsBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const source = tables[tableIndex];
  const parent = tables[parentIndex];
  const isComplete = columns.length > 0 && (kind !== 'ORPHANED_ROWS' || parentColumn !== '');

  const template = (): CheckTemplate => {
    const from = { schema: source.schema, table: source.table };
    if (kind === 'DUPLICATES') return { kind, source: { ...from, columns } };
    if (kind === 'MISSING_VALUES') return { kind, source: { ...from, column: columns[0] } };
    return { kind, source: { ...from, column: columns[0] }, parent: { schema: parent.schema, table: parent.table, column: parentColumn } };
  };

  const build = async (event: FormEvent) => {
    event.preventDefault();
    setIsBuilding(true);
    setError(null);
    try {
      onBuilt(await buildDatabaseCheck(environmentId, template()));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to build the check'));
      setIsBuilding(false);
    }
  };

  return (
    <form onSubmit={(event) => void build(event)} className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <label htmlFor="builder-kind" className={labelClass}>
          Look for
        </label>
        <select
          id="builder-kind"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as Kind);
            setColumns([]);
          }}
          className={inputClass}
        >
          {Object.entries(KIND_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TableSelect
          id="builder-table"
          label="Table"
          tables={tables}
          index={tableIndex}
          onChange={(index) => {
            setTableIndex(index);
            setColumns([]);
          }}
        />
        {kind === 'DUPLICATES' ? (
          <fieldset>
            <legend className={labelClass}>Columns that must be unique together</legend>
            <div className="mt-1 max-h-40 space-y-1 overflow-y-auto rounded-md border border-border bg-background p-2">
              {source.columns.map(({ name }) => (
                <label key={name} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={columns.includes(name)}
                    onChange={(event) => setColumns(event.target.checked ? [...columns, name] : columns.filter((column) => column !== name))}
                  />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <ColumnSelect id="builder-column" label="Column" table={source} value={columns[0] ?? ''} onChange={(column) => setColumns(column ? [column] : [])} />
        )}
      </div>
      {kind === 'ORPHANED_ROWS' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TableSelect
            id="builder-parent"
            label="Parent table"
            tables={tables}
            index={parentIndex}
            onChange={(index) => {
              setParentIndex(index);
              setParentColumn('');
            }}
          />
          <ColumnSelect id="builder-parent-column" label="Parent column" table={parent} value={parentColumn} onChange={setParentColumn} />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!isComplete || isBuilding}>
          {isBuilding && <Loader2 className="animate-spin" aria-hidden="true" />} Continue
        </Button>
      </div>
    </form>
  );
}

function TableSelect({ id, label, tables, index, onChange }: { id: string; label: string; tables: SchemaTable[]; index: number; onChange: (index: number) => void }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={index} onChange={(event) => onChange(Number(event.target.value))} className={inputClass}>
        {tables.map((table, i) => (
          <option key={`${table.schema}.${table.table}`} value={i}>
            {table.schema}.{table.table}
          </option>
        ))}
      </select>
    </div>
  );
}

function ColumnSelect({ id, label, table, value, onChange }: { id: string; label: string; table: SchemaTable; value: string; onChange: (column: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
        <option value="">Choose a column</option>
        {table.columns.map(({ name, dataType }) => (
          <option key={name} value={name}>
            {name} ({dataType})
          </option>
        ))}
      </select>
    </div>
  );
}
