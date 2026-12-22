export type ScriptStatus = 'DRAFT' | 'APPROVED';

export interface ScriptContent {
  code: string;
  fileName: string;
  status: string;
}

export interface ScriptChange {
  code?: string;
  fileName?: string;
  status?: ScriptStatus;
}

/**
 * Review rule: an approval covers exactly what was reviewed. Any edit returns the script to DRAFT,
 * unless the same request approves the edited version.
 */
export function reviewScriptChange(current: ScriptContent, change: ScriptChange) {
  const isEdited =
    (change.code !== undefined && change.code !== current.code) ||
    (change.fileName !== undefined && change.fileName !== current.fileName);
  const status = change.status ?? (isEdited ? 'DRAFT' : (current.status as ScriptStatus));
  return { status, isEdited, action: auditAction(current.status, status, isEdited) };
}

function auditAction(before: string, after: ScriptStatus, isEdited: boolean): string | null {
  if (after === 'APPROVED' && (isEdited || before !== 'APPROVED')) return 'script.approved';
  if (before === 'APPROVED' && after === 'DRAFT') return 'script.approval_revoked';
  return isEdited ? 'script.updated' : null;
}
