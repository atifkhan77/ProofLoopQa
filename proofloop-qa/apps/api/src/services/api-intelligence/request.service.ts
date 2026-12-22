import { Prisma, type ApiRequest } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { ApiRequestInput } from '../../validations/api-intelligence.validation';
import { recordAudit } from '../audit.service';

type Tx = Prisma.TransactionClient;

/** Column values for a validated request. Omitted or null body = SQL NULL; 0, false and "" are kept. */
export const toRequestData = (input: ApiRequestInput) => ({
  name: input.name,
  method: input.method,
  endpoint: input.endpoint,
  headers: input.headers ?? {},
  queryParams: input.queryParams ?? {},
  body: input.body === undefined || input.body === null ? Prisma.DbNull : (input.body as Prisma.InputJsonValue),
  // Default is a valid auth config, so stored data always matches authSchema.
  auth: input.auth ?? { type: 'none' },
  assertions: (input.assertions ?? []) as unknown as Prisma.InputJsonValue,
});

/**
 * Serializes changes of request positions within one collection, so concurrent creates and
 * reorders cannot collide on @@unique([collectionId, sequenceNumber]).
 */
const lockCollection = (tx: Tx, collectionId: string) =>
  tx.$queryRaw`SELECT id FROM "ApiCollection" WHERE id = ${collectionId} FOR UPDATE`;

async function nextSequenceNumber(tx: Tx, collectionId: string): Promise<number> {
  const { _max } = await tx.apiRequest.aggregate({ where: { collectionId }, _max: { sequenceNumber: true } });
  return (_max.sequenceNumber ?? 0) + 1; // max + 1 stays correct after deletes
}

interface Collection {
  id: string;
  projectId: string;
}

export const createRequest = (user: AuthUser, collection: Collection, input: ApiRequestInput): Promise<ApiRequest> =>
  prisma.$transaction(async (tx) => {
    await lockCollection(tx, collection.id);
    const request = await tx.apiRequest.create({
      data: { ...toRequestData(input), sequenceNumber: await nextSequenceNumber(tx, collection.id), collectionId: collection.id },
    });
    await auditRequest(tx, user, 'api_request.created', request, collection.projectId);
    return request;
  });

const auditRequest = (tx: Tx, user: AuthUser, action: string, request: ApiRequest, projectId: string, details = {}) =>
  recordAudit(
    user,
    { action, entityType: 'ApiRequest', entityId: request.id, projectId, details: { name: request.name, method: request.method, ...details } },
    tx,
  );

const EDITABLE = ['name', 'method', 'endpoint', 'headers', 'queryParams', 'body', 'auth', 'assertions'] as const;

export const updateRequest = (user: AuthUser, before: ApiRequest, projectId: string, input: ApiRequestInput): Promise<ApiRequest> =>
  prisma.$transaction(async (tx) => {
    const after = await tx.apiRequest.update({ where: { id: before.id }, data: toRequestData(input) });
    // Field names only: endpoint, headers, auth and body can hold credentials.
    const changedFields = EDITABLE.filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
    await auditRequest(tx, user, 'api_request.updated', after, projectId, { changedFields });
    return after;
  });

export const deleteRequest = (user: AuthUser, request: ApiRequest, projectId: string): Promise<void> =>
  prisma.$transaction(async (tx) => {
    await tx.apiRequest.delete({ where: { id: request.id } });
    await auditRequest(tx, user, 'api_request.deleted', request, projectId);
  });

export const duplicateRequest = (user: AuthUser, source: ApiRequest, projectId: string): Promise<ApiRequest> =>
  prisma.$transaction(async (tx) => {
    await lockCollection(tx, source.collectionId);
    const copy = await tx.apiRequest.create({
      data: {
        name: `${source.name} (copy)`,
        method: source.method,
        endpoint: source.endpoint,
        headers: source.headers ?? Prisma.DbNull,
        queryParams: source.queryParams ?? Prisma.DbNull,
        body: source.body ?? Prisma.DbNull,
        auth: source.auth ?? Prisma.DbNull,
        assertions: source.assertions ?? Prisma.DbNull,
        sequenceNumber: await nextSequenceNumber(tx, source.collectionId),
        collectionId: source.collectionId,
      },
    });
    await auditRequest(tx, user, 'api_request.created', copy, projectId, { copiedFrom: source.id });
    return copy;
  });

/** Assigns 1..n in the given order; false when `requestIds` is not exactly the current set. */
export const reorderRequests = (user: AuthUser, collection: Collection, requestIds: string[]): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    await lockCollection(tx, collection.id);
    const current = new Set((await tx.apiRequest.findMany({ where: { collectionId: collection.id }, select: { id: true } })).map((r) => r.id));
    if (current.size !== requestIds.length || !requestIds.every((id) => current.has(id))) return false;

    // The unique index is checked row by row: move everything out of the way first (negative
    // numbers never collide with the final 1..n), then set the final positions.
    await tx.$executeRaw`UPDATE "ApiRequest" SET "sequenceNumber" = -"sequenceNumber" WHERE "collectionId" = ${collection.id}`;
    await tx.$executeRaw`
      UPDATE "ApiRequest" AS r SET "sequenceNumber" = o.position::int
      FROM unnest(${requestIds}::text[]) WITH ORDINALITY AS o(id, position)
      WHERE r.id = o.id AND r."collectionId" = ${collection.id}`;
    await recordAudit(
      user,
      { action: 'api_collection.reordered', entityType: 'ApiCollection', entityId: collection.id, projectId: collection.projectId, details: { requestCount: requestIds.length } },
      tx,
    );
    return true;
  });

/** Creates a collection with its requests in one step (OpenAPI import). */
export const createCollectionWithRequests = (
  user: AuthUser,
  projectId: string,
  collection: { name: string; description: string | null },
  requests: ApiRequestInput[],
) =>
  prisma.$transaction(async (tx) => {
    const created = await tx.apiCollection.create({ data: { ...collection, projectId } });
    await tx.apiRequest.createMany({
      data: requests.map((request, index) => ({ ...toRequestData(request), sequenceNumber: index + 1, collectionId: created.id })),
    });
    await recordAudit(
      user,
      { action: 'api_collection.imported', entityType: 'ApiCollection', entityId: created.id, projectId, details: { name: created.name, requestCount: requests.length } },
      tx,
    );
    return { ...created, _count: { requests: requests.length } };
  });
