import type { Defect, Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { ACTIVE_STATUSES, closedAtAfter, isReopen } from '../defects/workflow';
import type { Transport } from './http-delivery';
import { IntegrationError, notFound } from './integration-error';
import { createIssue, fetchIssueStatus, toJiraConfig, type JiraConfig, type JiraDefect } from './jira-client';
import { decideStatus, type JiraIssueStatus, type StatusOutcome } from './jira-status';
import { findIntegration } from './settings.service';

const DEFECT_ENTITY = 'Defect';
const BATCH_SIZE = 25;
const CONCURRENCY = 5;

/**
 * Values of Defect.jiraStatus while there is no ticket yet. SYNCING is a claim: it keeps two
 * requests, also in different API processes, from creating an issue for the same defect.
 */
const CLAIMED = 'SYNCING';
const UNCONFIRMED = 'UNCONFIRMED';
/** Longer than any delivery with its retries. An older claim belongs to a process that died. */
const CLAIM_TTL_MS = 2 * 60_000;

export const loadJiraConfig = async (projectId: string): Promise<JiraConfig> => toJiraConfig(await findIntegration(projectId, 'JIRA'));

/** Reads a defect under a row lock. */
async function lockDefect(tx: Prisma.TransactionClient, defectId: string): Promise<Defect> {
  await tx.$queryRaw`SELECT 1 FROM "Defect" WHERE "id" = ${defectId} FOR UPDATE`;
  const defect = await tx.defect.findUnique({ where: { id: defectId } });
  if (!defect) throw notFound('Defect'); // deleted by a concurrent request
  return defect;
}

/**
 * Writes sync metadata of a locked defect. updatedAt stays as it is: it is the edit precondition
 * of open forms, and a sync is no edit.
 */
const writeSyncState = (tx: Prisma.TransactionClient, defect: Defect, data: Prisma.DefectUpdateInput) =>
  tx.defect.update({ where: { id: defect.id }, data: { ...data, updatedAt: defect.updatedAt } });

/** Existing ticket, or null after claiming the defect for this request. */
const claimDefect = (defectId: string) =>
  prisma.$transaction(async (tx) => {
    const defect = await lockDefect(tx, defectId);
    if (defect.jiraTicketId) return defect.jiraTicketId;
    const claimedAt = defect.jiraStatus === CLAIMED ? (defect.jiraSyncedAt?.getTime() ?? 0) : 0;
    if (Date.now() - claimedAt < CLAIM_TTL_MS) {
      throw new IntegrationError('config', 'A Jira issue is already being created for this defect. Try again in a moment.', 409);
    }
    await writeSyncState(tx, defect, { jiraStatus: CLAIMED, jiraSyncedAt: new Date() });
    return null;
  });

const releaseClaim = (defectId: string, jiraStatus: string | null) =>
  prisma.$transaction(async (tx) => {
    const defect = await lockDefect(tx, defectId);
    if (!defect.jiraTicketId) await writeSyncState(tx, defect, { jiraStatus, jiraSyncedAt: null });
  });

const linkIssue = (actor: AuthUser, defectId: string, issueKey: string) =>
  prisma.$transaction(async (tx) => {
    const defect = await lockDefect(tx, defectId);
    await writeSyncState(tx, defect, { jiraTicketId: issueKey, jiraStatus: null, jiraSyncedAt: new Date() });
    const details = { changes: { jiraTicketId: { from: defect.jiraTicketId, to: issueKey } } };
    await recordAudit(actor, { action: 'defect.jira_linked', entityType: DEFECT_ENTITY, entityId: defectId, projectId: defect.projectId, details }, tx);
  });

/** Creates the Jira issue of a defect, at most once. */
export async function pushDefect(
  actor: AuthUser,
  projectId: string,
  defect: JiraDefect & { id: string },
  transport?: Transport,
): Promise<{ issueKey: string; created: boolean }> {
  const config = await loadJiraConfig(projectId);
  const existing = await claimDefect(defect.id);
  if (existing) return { issueKey: existing, created: false };

  let issueKey: string;
  try {
    issueKey = await createIssue(config, defect, transport);
  } catch (error) {
    const isUnconfirmed = error instanceof IntegrationError && error.kind === 'unknown_outcome';
    await releaseClaim(defect.id, isUnconfirmed ? UNCONFIRMED : null);
    throw error;
  }
  await linkIssue(actor, defect.id, issueKey);
  return { issueKey, created: true };
}

/** Last status change made in ProofLoop; changes taken over from Jira are marked with their source. */
async function localStatusChangedAt(tx: Prisma.TransactionClient, defect: Defect): Promise<Date> {
  const rows = await tx.$queryRaw<Array<{ at: Date | null }>>`
    SELECT max("createdAt") AS at FROM "AuditLog"
    WHERE "entityType" = ${DEFECT_ENTITY} AND "entityId" = ${defect.id}
      AND "details" #> '{changes,status}' IS NOT NULL
      AND "details" ->> 'source' IS DISTINCT FROM 'JIRA'`;
  return rows[0]?.at ?? defect.createdAt;
}

export interface PullResult {
  defectId: string;
  bugId: string;
  jiraTicketId: string | null;
  outcome: StatusOutcome | 'failed';
  previousStatus: string;
  status: string;
  jiraStatus: string | null;
  error?: string;
}

type LinkedDefect = Pick<Defect, 'id' | 'bugId' | 'status' | 'jiraTicketId' | 'jiraStatus'>;

/** One audit entry per workflow step, so that a reopen is counted as one. */
async function auditPull(tx: Prisma.TransactionClient, actor: AuthUser, defect: Defect, remote: JiraIssueStatus, path: string[]) {
  const entry = { entityType: DEFECT_ENTITY, entityId: defect.id, projectId: defect.projectId };
  const jiraStatus = defect.jiraStatus === remote.name ? {} : { jiraStatus: { from: defect.jiraStatus, to: remote.name } };
  if (path.length === 0 && defect.jiraStatus !== remote.name) {
    await recordAudit(actor, { ...entry, action: 'defect.jira_status_pulled', details: { source: 'JIRA', changes: jiraStatus } }, tx);
  }
  let from = defect.status;
  for (const [index, to] of path.entries()) {
    const action = isReopen(from, to) ? 'defect.reopened' : 'defect.updated';
    const changes = { status: { from, to }, ...(index === 0 ? jiraStatus : {}) };
    await recordAudit(actor, { ...entry, action, details: { source: 'JIRA', jiraTicketId: defect.jiraTicketId, changes } }, tx);
    from = to;
  }
}

const storeRemoteStatus = (actor: AuthUser, linked: LinkedDefect, remote: JiraIssueStatus, applyStatus: boolean) =>
  prisma.$transaction(async (tx): Promise<PullResult> => {
    const defect = await lockDefect(tx, linked.id);
    if (defect.jiraTicketId !== linked.jiraTicketId) throw new IntegrationError('rejected', 'The defect was linked to another ticket meanwhile');
    const statusChangedAt = await localStatusChangedAt(tx, defect);
    const local = { status: defect.status, statusChangedAt, lastSyncedAt: defect.jiraSyncedAt };
    const { outcome, path } = decideStatus(local, remote, applyStatus);
    const now = new Date();
    const status = path.at(-1) ?? defect.status;
    const synced = { jiraStatus: remote.name, jiraSyncedAt: now };
    if (path.length === 0) {
      await writeSyncState(tx, defect, synced);
    } else {
      await tx.defect.update({ where: { id: defect.id }, data: { ...synced, status, closedAt: closedAtAfter(defect.status, status, defect.closedAt, now) } });
    }
    await auditPull(tx, actor, defect, remote, path);
    return { defectId: defect.id, bugId: defect.bugId, jiraTicketId: defect.jiraTicketId, outcome, previousStatus: defect.status, status, jiraStatus: remote.name };
  });

/** Reads the status of the linked issue; changes the defect status only with `applyStatus`. */
export async function pullDefect(actor: AuthUser, config: JiraConfig, linked: LinkedDefect, applyStatus: boolean, transport?: Transport): Promise<PullResult> {
  const remote = await fetchIssueStatus(config, linked.jiraTicketId ?? '', transport);
  return storeRemoteStatus(actor, linked, remote, applyStatus);
}

/** Refused credentials or an unreachable host fail for every defect alike. */
const stopsBatch = (error: IntegrationError) => error.kind === 'auth' || error.kind === 'unavailable' || error.kind === 'config';

async function pullBatch(defects: LinkedDefect[], pull: (defect: LinkedDefect) => Promise<PullResult>) {
  const results: PullResult[] = [];
  const queue = [...defects];
  let stoppedReason: string | null = null;

  const worker = async () => {
    for (let defect = queue.shift(); defect && stoppedReason === null; defect = queue.shift()) {
      try {
        results.push(await pull(defect));
      } catch (error) {
        if (!(error instanceof IntegrationError)) throw error;
        if (stopsBatch(error) && error.status !== 404) stoppedReason ??= error.message;
        const { id: defectId, bugId, jiraTicketId, status, jiraStatus } = defect;
        results.push({ defectId, bugId, jiraTicketId, outcome: 'failed', previousStatus: status, status, jiraStatus, error: error.message });
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  results.sort((a, b) => a.bugId.localeCompare(b.bugId, undefined, { numeric: true }));
  return { results, stoppedReason };
}

const LINKED: Prisma.DefectWhereInput = { AND: [{ jiraTicketId: { not: null } }, { jiraTicketId: { not: '' } }] };

/**
 * One bounded batch of a project sync. Callers pass `nextCursor` back until it is null, so that a
 * project of any size is covered without one long request.
 */
export async function pullProject(
  actor: AuthUser,
  projectId: string,
  options: { applyStatus: boolean; cursor?: string },
  transport?: Transport,
) {
  const config = await loadJiraConfig(projectId);
  const rows = await prisma.defect.findMany({
    where: { projectId, ...LINKED, ...(options.cursor ? { id: { gt: options.cursor } } : {}) },
    select: { id: true, bugId: true, status: true, jiraTicketId: true, jiraStatus: true },
    orderBy: { id: 'asc' },
    take: BATCH_SIZE + 1,
  });
  const batch = rows.slice(0, BATCH_SIZE);
  const { results, stoppedReason } = await pullBatch(batch, (defect) => pullDefect(actor, config, defect, options.applyStatus, transport));
  const hasMore = rows.length > BATCH_SIZE && stoppedReason === null;
  return { results, stoppedReason, nextCursor: hasMore ? batch[batch.length - 1].id : null };
}

const issueUrl = (jiraHost: string | null | undefined, ticket: string | null) =>
  jiraHost?.startsWith('https://') && ticket ? `${jiraHost.replace(/\/+$/, '')}/browse/${encodeURIComponent(ticket)}` : null;

/** Linked defects, or active defects that have no ticket yet. */
export async function listSyncDefects(projectId: string, query: { linked: boolean; limit: number; offset: number }) {
  const unlinked: Prisma.DefectWhereInput = { OR: [{ jiraTicketId: null }, { jiraTicketId: '' }], status: { in: ACTIVE_STATUSES } };
  const where: Prisma.DefectWhereInput = { projectId, ...(query.linked ? LINKED : unlinked) };
  const [integration, total, defects] = await Promise.all([
    findIntegration(projectId, 'JIRA'),
    prisma.defect.count({ where }),
    prisma.defect.findMany({
      where,
      select: { id: true, bugId: true, title: true, status: true, jiraTicketId: true, jiraStatus: true, jiraSyncedAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
      skip: query.offset,
    }),
  ]);
  return { total, items: defects.map((defect) => ({ ...defect, jiraUrl: issueUrl(integration?.jiraHost, defect.jiraTicketId) })) };
}
