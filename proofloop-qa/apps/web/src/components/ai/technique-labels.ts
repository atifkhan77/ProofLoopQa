import type { DraftSource, Technique } from '@/lib/api/ai';

export const TECHNIQUE_LABELS: Record<Technique, string> = {
  EQUIVALENCE_PARTITIONING: 'Equivalence partitioning',
  BOUNDARY: 'Boundary',
  NEGATIVE: 'Negative',
  STATE: 'State',
  SECURITY: 'Security',
};

export const sourceLabel = (source: DraftSource, model: string | null) =>
  source === 'AI' ? `AI generated${model ? ` (${model})` : ''}` : 'Template';
