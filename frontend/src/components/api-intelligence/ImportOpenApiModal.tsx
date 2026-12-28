import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { importOpenApi, previewOpenApi, type ApiCollection, type OpenApiDocument, type OpenApiPreview } from '@/lib/api/api-intelligence';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { METHOD_COLORS } from './method-colors';
import Modal, { ErrorNote } from './Modal';
import { fieldClass } from './styles';

/** The API accepts 1 MB per request. */
const MAX_BYTES = 1024 * 1024;

/** The parsed document, or the reason why the text cannot be used. */
function parseDocument(text: string): { document: OpenApiDocument } | { problem: string } {
  if (!text.trim()) return { problem: 'Paste an OpenAPI 3 document' };
  if (new Blob([text]).size > MAX_BYTES) return { problem: 'The document is larger than 1 MB' };
  try {
    const document: unknown = JSON.parse(text);
    if (typeof document === 'object' && document !== null && !Array.isArray(document)) return { document: document as OpenApiDocument };
    return { problem: 'The document must be a JSON object' };
  } catch {
    return { problem: 'The document is not valid JSON. YAML is not supported; convert it to JSON first.' };
  }
}

const importError = (err: unknown, fallback: string) =>
  getApiStatus(err) === 413 ? 'The document is larger than 1 MB' : getApiErrorMessage(err, fallback);

interface ImportOpenApiModalProps {
  projectId: string;
  onClose: () => void;
  onImported: (collection: ApiCollection) => void;
}

export default function ImportOpenApiModal({ projectId, onClose, onImported }: ImportOpenApiModalProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [preview, setPreview] = useState<{ document: OpenApiDocument; result: OpenApiPreview } | null>(null);

  const attempt = async (fallback: string, action: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(importError(err, fallback));
    } finally {
      setIsBusy(false);
    }
  };

  const showPreview = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseDocument(text);
    if ('problem' in parsed) {
      setError(parsed.problem);
      return;
    }
    const { document } = parsed;
    void attempt('Failed to read the document', async () => setPreview({ document, result: await previewOpenApi(projectId, document) }));
  };

  return (
    <Modal title="Import OpenAPI" description="Creates a collection from an OpenAPI 3 document in JSON format." onClose={onClose} className="max-w-2xl">
      {error && <div className="mb-4"><ErrorNote message={error} /></div>}
      {preview ? (
        <PreviewForm
          preview={preview.result}
          isBusy={isBusy}
          onBack={() => setPreview(null)}
          onImport={(name, operations) =>
            void attempt('Failed to import the document', async () => onImported(await importOpenApi(projectId, { document: preview.document, name, operations })))
          }
        />
      ) : (
        <form onSubmit={showPreview} className="space-y-4" noValidate>
          <div>
            <label htmlFor="openapi-text" className="block text-sm font-medium text-foreground">OpenAPI document (JSON, up to 1 MB)</label>
            <textarea
              id="openapi-text"
              rows={12}
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              placeholder={'{ "openapi": "3.0.3", "info": { … }, "paths": { … } }'}
              className={`${fieldClass} font-mono`}
            />
            <p className="mt-1 text-xs text-sidebar-foreground">References to other files or URLs are not loaded.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isBusy}>
              {isBusy && <Loader2 className="animate-spin" aria-hidden="true" />} Preview
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

interface PreviewFormProps {
  preview: OpenApiPreview;
  isBusy: boolean;
  onBack: () => void;
  onImport: (name: string, operations: string[]) => void;
}

function PreviewForm({ preview, isBusy, onBack, onImport }: PreviewFormProps) {
  const [name, setName] = useState(preview.title);
  const [selected, setSelected] = useState(() => new Set(preview.operations.map((o) => o.key)));

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const allSelected = selected.size === preview.operations.length;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onImport(name, preview.operations.map((o) => o.key).filter((key) => selected.has(key)));
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="import-name" className="block text-sm font-medium text-foreground">Collection Name</label>
        <input id="import-name" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} autoComplete="off" />
      </div>
      {(preview.serverUrl || preview.variables.length > 0) && (
        <div className="space-y-1 rounded-md border border-border bg-background p-3 text-xs text-sidebar-foreground">
          {preview.serverUrl && (
            <p>Base URL for your environment: <code className="break-all font-mono text-foreground">{preview.serverUrl}</code></p>
          )}
          {preview.variables.length > 0 && (
            <p>Variables to define before running: <code className="break-words font-mono text-foreground">{preview.variables.join(', ')}</code></p>
          )}
        </div>
      )}
      {preview.warnings.length > 0 && (
        <details className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground">
          <summary className="cursor-pointer font-semibold">
            {preview.warnings.length} {preview.warnings.length === 1 ? 'part was' : 'parts were'} not imported as written
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {preview.warnings.map((w) => <li key={w} className="break-words">{w}</li>)}
          </ul>
        </details>
      )}
      <fieldset>
        <legend className="text-sm font-medium text-foreground">
          Operations ({selected.size} of {preview.operations.length} selected)
        </legend>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setSelected(new Set(allSelected ? [] : preview.operations.map((o) => o.key)))}
        >
          {allSelected ? 'Clear selection' : 'Select all'}
        </Button>
        <ul className="mt-1 max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border bg-background">
          {preview.operations.map((o) => (
            <li key={o.key}>
              <label className="flex items-center gap-3 px-3 py-2 text-sm">
                <input type="checkbox" checked={selected.has(o.key)} onChange={() => toggle(o.key)} className="h-4 w-4 shrink-0" />
                <span className={`w-12 shrink-0 text-[10px] font-bold ${METHOD_COLORS[o.method]}`}>{o.method}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{o.name}</span>
                  <span className="block truncate font-mono text-xs text-sidebar-foreground">{o.endpoint}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onBack} disabled={isBusy}>Back</Button>
        <Button type="submit" disabled={isBusy || selected.size === 0 || !name.trim()}>
          {isBusy && <Loader2 className="animate-spin" aria-hidden="true" />} Import {selected.size} {selected.size === 1 ? 'request' : 'requests'}
        </Button>
      </div>
    </form>
  );
}
