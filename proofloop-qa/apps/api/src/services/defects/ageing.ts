export const DAY_MS = 86_400_000;

/** Age in whole days since creation, both ends inclusive. Used by the list filter and the trends. */
export const AGE_BUCKETS = [
  { key: '0-7', min: 0, max: 7 },
  { key: '8-30', min: 8, max: 30 },
  { key: '31-90', min: 31, max: 90 },
  { key: '91+', min: 91, max: null },
] as const;

export const AGE_BUCKET_KEYS = ['0-7', '8-30', '31-90', '91+'] as const;
export type AgeBucketKey = (typeof AGE_BUCKET_KEYS)[number];

export function ageBucketOf(createdAt: Date, now: Date): AgeBucketKey {
  const days = Math.max(0, Math.floor((now.getTime() - createdAt.getTime()) / DAY_MS));
  return AGE_BUCKETS.find((bucket) => bucket.max === null || days <= bucket.max)!.key;
}

/** createdAt range (gt exclusive, lte inclusive) that holds exactly the defects of a bucket. */
export function createdAtRange(key: AgeBucketKey, now: Date): { gt?: Date; lte?: Date } {
  const { min, max } = AGE_BUCKETS.find((bucket) => bucket.key === key)!;
  return {
    ...(max === null ? {} : { gt: new Date(now.getTime() - (max + 1) * DAY_MS) }),
    ...(min === 0 ? {} : { lte: new Date(now.getTime() - min * DAY_MS) }),
  };
}
