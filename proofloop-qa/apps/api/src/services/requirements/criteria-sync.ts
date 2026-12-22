/** Per requirement. */
export const MAX_CRITERIA = 50;

export interface CriteriaSyncPlan {
  removeIds: string[];
  edits: { id: string; description: string }[];
  additions: string[];
  /** IDs in the request that the requirement does not have (removed meanwhile, or from another requirement). */
  unknownIds: string[];
}

/** Steps that turn the `current` criteria into the `wanted` list. Unchanged entries need no step. */
export function planCriteriaSync(
  current: ReadonlyArray<{ id: string; description: string }>,
  wanted: ReadonlyArray<{ id?: string; description: string }>,
): CriteriaSyncPlan {
  const currentById = new Map(current.map((item) => [item.id, item.description]));
  const wantedIds = new Set(wanted.flatMap((item) => (item.id ? [item.id] : [])));
  const existing = wanted.filter((item): item is { id: string; description: string } => Boolean(item.id));
  return {
    removeIds: current.filter((item) => !wantedIds.has(item.id)).map((item) => item.id),
    edits: existing.filter((item) => currentById.has(item.id) && currentById.get(item.id) !== item.description),
    additions: wanted.filter((item) => !item.id).map((item) => item.description),
    unknownIds: existing.filter((item) => !currentById.has(item.id)).map((item) => item.id),
  };
}
