import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { InputField } from '@/components/risks/FormField';
import RiskDialog from '@/components/risks/RiskDialog';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { updateQualityGateConfig, type GateThresholds, type QualityGateConfig } from '@/lib/api/quality-gate';

const CHECKBOXES = [
  {
    field: 'requireFullCoverage',
    label: 'Require 100% Requirement Coverage',
    hint: 'Blocks while a requirement has no test case or an active critical defect.',
  },
  {
    field: 'requireCriticalRiskCoverage',
    label: 'Require Critical Risk Mitigation',
    hint: 'Blocks while a high or critical risk has no linked test case that passes. Closed and accepted risks do not block, nor do mitigated risks with a residual score below 12.',
  },
] as const;

const NUMBERS = [
  { field: 'minPassRate', label: 'Minimum Pass Rate (%)', max: 100 },
  { field: 'minRequirementCoverage', label: 'Minimum Requirement Coverage (%)', max: 100 },
  { field: 'maxActiveCriticalDefects', label: 'Max Active Critical Defects', max: 100000 },
  { field: 'maxActiveHighDefects', label: 'Max Active High Defects', max: 100000 },
] as const;
type NumberField = (typeof NUMBERS)[number]['field'];

interface GateConfigDialogProps {
  projectId: string;
  config: QualityGateConfig;
  onClose: () => void;
  onSaved: () => void;
}

export default function GateConfigDialog({ projectId, config, onClose, onSaved }: GateConfigDialogProps) {
  const [flags, setFlags] = useState({
    requireFullCoverage: config.requireFullCoverage,
    requireCriticalRiskCoverage: config.requireCriticalRiskCoverage,
  });
  // Kept as text, so that a field can be empty while the user types. `required` stops an empty submit.
  const [numbers, setNumbers] = useState<Record<NumberField, string>>({
    minPassRate: String(config.minPassRate),
    minRequirementCoverage: String(config.minRequirementCoverage),
    maxActiveCriticalDefects: String(config.maxActiveCriticalDefects),
    maxActiveHighDefects: String(config.maxActiveHighDefects),
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    const data: GateThresholds = {
      ...flags,
      minPassRate: Number(numbers.minPassRate),
      minRequirementCoverage: Number(numbers.minRequirementCoverage),
      maxActiveCriticalDefects: Number(numbers.maxActiveCriticalDefects),
      maxActiveHighDefects: Number(numbers.maxActiveHighDefects),
    };
    try {
      await updateQualityGateConfig(projectId, data);
      onSaved();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save quality gate configuration'));
      setIsSaving(false);
    }
  };

  return (
    <RiskDialog title="Configure Release Quality Gate" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        {error && <ErrorAlert message={error} />}
        {CHECKBOXES.map(({ field, label, hint }) => (
          <div key={field} className="flex items-start gap-3">
            <input
              id={`gate-${field}`}
              type="checkbox"
              checked={flags[field]}
              onChange={(event) => setFlags({ ...flags, [field]: event.target.checked })}
              aria-describedby={`gate-${field}-hint`}
              className="mt-1 h-4 w-4 rounded border-border"
            />
            <div>
              <label htmlFor={`gate-${field}`} className="text-sm font-medium text-foreground">
                {label}
              </label>
              <p id={`gate-${field}-hint`} className="text-xs text-sidebar-foreground">
                {hint}
              </p>
            </div>
          </div>
        ))}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {NUMBERS.map(({ field, label, max }) => (
            <InputField
              key={field}
              id={`gate-${field}`}
              label={label}
              type="number"
              min={0}
              max={max}
              step={1}
              required
              value={numbers[field]}
              onChange={(event) => setNumbers({ ...numbers, [field]: event.target.value })}
            />
          ))}
        </div>
        <p className="text-xs text-sidebar-foreground">
          A minimum of 0 is not enforced. An enforced minimum blocks the release while there is no data to measure.
        </p>
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Save Configuration
          </Button>
        </div>
      </form>
    </RiskDialog>
  );
}
