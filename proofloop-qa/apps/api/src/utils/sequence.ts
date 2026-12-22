import { isUniqueViolation } from './http-error';

const MAX_ATTEMPTS = 5;

/** Next ID after the highest existing number: ["TC-001", "TC-007"] with prefix "TC" gives "TC-008". */
export function nextSequentialId(prefix: string, existing: readonly string[], offset = 0): string {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  const highest = existing.reduce((max, id) => Math.max(max, Number(pattern.exec(id)?.[1] ?? 0)), 0);
  return `${prefix}-${String(highest + 1 + offset).padStart(3, '0')}`;
}

/**
 * Creates a row whose readable ID is allocated by the server. Two concurrent creates can pick the
 * same ID; the unique index rejects one of them, which re-reads the existing IDs and tries again.
 * `create` must be atomic (one statement or one transaction).
 */
export async function createWithSequentialId<T>(
  prefix: string,
  listExisting: () => Promise<string[]>,
  create: (id: string) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const id = nextSequentialId(prefix, await listExisting());
    try {
      return await create(id);
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}
