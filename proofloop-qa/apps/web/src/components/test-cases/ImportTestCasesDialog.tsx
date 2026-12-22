import { useState, type ChangeEvent } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import { importTestCases, type ImportReport } from '@/lib/api/test-cases';
import { getApiErrorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import Modal from './Modal';
import { downloadBlob } from './download';
import { plural } from './labels';

const MAX_BYTES = 1024 * 1024;
const MAX_SHOWN = 100;
const TEMPLATE = [
  'ID,Title,Description,Preconditions,Test Data,Priority,Type,Automation Status,Requirement,Tags,Step Action,Expected Result',
  'TC-001,Valid login,,User exists,user@example.com,HIGH,UI,MANUAL,,smoke; login,Open the login page,The login form is shown',
  ',,,,,,,,,,Submit valid credentials,The dashboard is shown',
  '',
].join('\r\n');

interface ImportTestCasesDialogProps {
  projectId: string;
  onClose: () => void;
  onImported: (count: number) => void;
}

/** Choose a file, review the dry run, then import everything or nothing. */
export default function ImportTestCasesDialog({ projectId, onClose, onImported }: ImportTestCasesDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setReport(null);
      setError(getApiErrorMessage(err, fallback));
    } finally {
      setIsBusy(false);
    }
  };

  const preview = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = ''; // choosing the corrected file again must fire a change event
    if (!chosen) return;
    setFile(chosen);
    setReport(null);
    if (chosen.size > MAX_BYTES) {
      setError('The file is larger than 1 MB. Split it into smaller files.');
      return;
    }
    void run(async () => setReport(await importTestCases(projectId, chosen, true)), 'The file could not be read');
  };

  const commit = () => {
    if (!file) return;
    void run(async () => onImported((await importTestCases(projectId, file, false)).created), 'The import failed. Nothing was imported.');
  };

  return (
    <Modal title="Import Test Cases" onClose={onClose}>
      <div className="space-y-4">
        <FormatHelp />
        <div>
          <label htmlFor="tc-import-file" className="block text-sm font-medium text-foreground">CSV file</label>
          <input id="tc-import-file" type="file" accept=".csv,text/csv" onChange={preview} disabled={isBusy} className="mt-1 block w-full text-sm text-foreground" />
          {file && <p className="mt-1 text-xs text-sidebar-foreground">Selected: {file.name}</p>}
        </div>
        {isBusy && (
          <p role="status" className="flex items-center gap-2 text-sm text-sidebar-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Working on the file...
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {report && <Preview report={report} />}
        <div className="flex justify-end gap-3 border-t border-border pt-4">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={commit} disabled={isBusy || !report?.valid || report.errors.length > 0}>
            Import{report && !report.errors.length ? ` ${plural(report.valid, 'test case')}` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function FormatHelp() {
  return (
    <details className="rounded-lg border border-border p-3 text-sm text-sidebar-foreground" open>
      <summary className="cursor-pointer font-medium text-foreground">File format</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>UTF-8 CSV with a header row, at most 1 MB and 1000 rows. Only the Title column is required.</li>
        <li>
          One step per row. The first row holds the test case and its first step. For each further step, add a row below it that fills only
          Step Action and Expected Result.
        </li>
        <li>Priority: HIGH, MEDIUM, LOW. Type: FUNCTIONAL, UI, API, DATABASE, REGRESSION, SECURITY. Automation Status: MANUAL, IN_PROGRESS, AUTOMATED.</li>
        <li>Empty cells become MEDIUM, FUNCTIONAL and MANUAL. An empty ID gets the next free TC number.</li>
        <li>Requirement is the ID of a requirement in this project, such as REQ-001. Separate tags with semicolons.</li>
        <li>Exported files put an apostrophe before text that starts with =, +, - or @. The import removes it.</li>
      </ul>
      <Button variant="link" size="sm" className="mt-2 px-0" onClick={() => downloadBlob(new Blob([TEMPLATE], { type: 'text/csv' }), 'test-cases-template.csv')}>
        <Download aria-hidden="true" /> Download template
      </Button>
    </details>
  );
}

const cellClass = 'px-3 py-2 text-left align-top';

function Preview({ report }: { report: ImportReport }) {
  if (report.errors.length) {
    return (
      <section aria-label="Import errors" className="space-y-2">
        <p role="alert" className="text-sm font-medium text-destructive">
          {plural(report.errors.length, 'error')} found. Correct the file and choose it again; nothing has been imported.
        </p>
        <div className="relative max-h-64 overflow-auto rounded-lg border border-border">
          <table className="min-w-full text-sm text-foreground">
            <thead className="bg-sidebar-accent"><tr><th scope="col" className={cellClass}>Line</th><th scope="col" className={cellClass}>Column</th><th scope="col" className={cellClass}>Problem</th></tr></thead>
            <tbody>
              {report.errors.slice(0, MAX_SHOWN).map((item, index) => (
                <tr key={index} className="border-t border-border"><td className={cellClass}>{item.line}</td><td className={cellClass}>{item.column ?? '–'}</td><td className={cellClass}>{item.message}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.errors.length > MAX_SHOWN && <p className="text-xs text-sidebar-foreground">Showing the first {MAX_SHOWN}.</p>}
      </section>
    );
  }
  return (
    <section aria-label="Import preview" className="space-y-2">
      <p role="status" className="flex items-center gap-2 text-sm font-medium text-foreground">
        <CheckCircle2 className="h-4 w-4 text-green-500" aria-hidden="true" /> {plural(report.valid, 'test case')} ready to import.
      </p>
      <div className="relative max-h-64 overflow-auto rounded-lg border border-border">
        <table className="min-w-full text-sm text-foreground">
          <thead className="bg-sidebar-accent"><tr>{['ID', 'Title', 'Priority', 'Type', 'Steps'].map((name) => <th key={name} scope="col" className={cellClass}>{name}</th>)}</tr></thead>
          <tbody>
            {report.rows.slice(0, MAX_SHOWN).map((row) => (
              <tr key={row.line} className="border-t border-border">
                <td className={cellClass}>{row.tcId}</td><td className={cellClass}>{row.title}</td><td className={cellClass}>{row.priority}</td><td className={cellClass}>{row.testType}</td><td className={cellClass}>{row.stepCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.rows.length > MAX_SHOWN && <p className="text-xs text-sidebar-foreground">Showing the first {MAX_SHOWN}.</p>}
    </section>
  );
}
