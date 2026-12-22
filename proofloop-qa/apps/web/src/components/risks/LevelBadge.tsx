import type { RiskLevel } from '@/lib/api/risks';
import { LEVEL_BADGE } from './risk-display';

export default function LevelBadge({ level }: { level: RiskLevel }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${LEVEL_BADGE[level]}`}>
      {level}
    </span>
  );
}
