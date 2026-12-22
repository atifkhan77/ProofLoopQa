import { useState, type FormEvent } from 'react';
import { Loader2, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { startCollectionRun } from '@/lib/api/api-intelligence';
import type { Environment } from '@/lib/api/environments';
import { getApiErrorMessage } from '@/lib/api-error';
import Modal, { ErrorNote } from './Modal';
import { fieldClass } from './styles';

interface RunCollectionModalProps {
  collectionId: string;
  requestCount: number;
  environments: Environment[];
  onClose: () => void;
  onStarted: (runId: string) => void;
}

export default function RunCollectionModal({ collectionId, requestCount, environments, onClose, onStarted }: RunCollectionModalProps) {
  const [environmentId, setEnvironmentId] = useState('');
  const [stopOnFailure, setStopOnFailure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const start = async (event: FormEvent) => {
    event.preventDefault();
    setIsStarting(true);
    setError(null);
    try {
      const run = await startCollectionRun(collectionId, { environmentId: environmentId || undefined, stopOnFailure });
      onStarted(run.id);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to start the run'));
      setIsStarting(false);
    }
  };

  return (
    <Modal
      title="Run collection"
      description={`Sends ${requestCount} ${requestCount === 1 ? 'request' : 'requests'} in order. Each one counts against your organization's execution limit.`}
      onClose={onClose}
    >
      <form onSubmit={start} className="space-y-4" noValidate>
        {error && <ErrorNote message={error} />}
        <div>
          <label htmlFor="run-col-env" className="block text-sm font-medium text-foreground">Environment</label>
          <select id="run-col-env" value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)} className={fieldClass}>
            <option value="">-- No Environment --</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>{env.name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={stopOnFailure} onChange={(e) => setStopOnFailure(e.target.checked)} className="h-4 w-4" />
          Stop at the first failure
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={isStarting}>
            {isStarting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PlayCircle aria-hidden="true" />} Start run
          </Button>
        </div>
      </form>
    </Modal>
  );
}
