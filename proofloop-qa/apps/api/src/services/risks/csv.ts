import type { RiskView } from './risk.service';

/** Spreadsheets run a cell that starts with one of these as a formula (OWASP CSV injection). */
const FORMULA_START = /^\s*[=+\-@\t\r\n]/;

export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const COLUMNS: ReadonlyArray<readonly [string, (risk: RiskView) => string | number | null]> = [
  ['Title', (risk) => risk.title],
  ['Description', (risk) => risk.description],
  ['Requirement', (risk) => risk.requirement.reqId],
  ['Requirement title', (risk) => risk.requirement.title],
  ['Module', (risk) => risk.module.name],
  ['Status', (risk) => risk.status],
  ['Level', (risk) => risk.level],
  ['Probability', (risk) => risk.probability],
  ['Impact', (risk) => risk.impact],
  ['Score', (risk) => risk.riskScore],
  ['Residual probability', (risk) => risk.residualProbability],
  ['Residual impact', (risk) => risk.residualImpact],
  ['Residual score', (risk) => risk.residualScore],
  ['Mitigation', (risk) => risk.mitigation],
  ['Created', (risk) => risk.createdAt.toISOString()],
  ['Updated', (risk) => risk.updatedAt.toISOString()],
];

/** RFC 4180 CSV. The byte order mark makes Excel read it as UTF-8. */
export function risksToCsv(risks: RiskView[]): string {
  const rows = risks.map((risk) => COLUMNS.map(([, read]) => csvCell(read(risk))).join(','));
  return `\uFEFF${[COLUMNS.map(([name]) => name).join(','), ...rows].join('\r\n')}\r\n`;
}
