const { EXTENSIONS } = require('./content');
const { isEvidenceId } = require('./storage');

const MANIFEST_VERSION = 1;
const SHA256 = /^[0-9a-f]{64}$/;
const TYPES = new Set(['screenshot', 'video', 'trace', 'archive', 'text']);
const LEGACY_TYPES = new Set(['log', 'screenshot', 'trace', 'har', 'video']);
const MAX_LEGACY_ITEMS = 100;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value) => (Array.isArray(value) ? value.filter(isObject) : []);
const text = (value, fallback) => (typeof value === 'string' && value ? value : fallback);

const isStoredArtifact = (item) =>
  isEvidenceId(item.id) &&
  TYPES.has(item.type) &&
  Object.hasOwn(EXTENSIONS, item.contentType) &&
  Number.isSafeInteger(item.sizeBytes) &&
  typeof item.sha256 === 'string' &&
  SHA256.test(item.sha256);

/** Value for AutomationExecution.artifacts. `storedCount` and `types` exist for database filters. */
function createManifest({ items, skipped, skippedCount, secretsInRun }) {
  return {
    version: MANIFEST_VERSION,
    storedCount: items.length,
    types: [...new Set(items.map((item) => item.type))],
    secretsInRun,
    items,
    skipped,
    skippedCount,
  };
}

/** The files are gone; what was captured stays listed. */
const markRemoved = (manifest, removedAt) => ({ ...manifest, storedCount: 0, types: [], removedAt: removedAt.toISOString() });

/** Rows written before files were stored: an array of free-form entries that never had a file. */
const parseLegacy = (value) =>
  listOf(value)
    .slice(0, MAX_LEGACY_ITEMS)
    .map((item, index) => ({
      id: text(item.id, `legacy-${index + 1}`),
      name: text(item.name, 'Unnamed artifact'),
      type: LEGACY_TYPES.has(item.type) ? item.type : 'other',
    }));

/** Reads any value of AutomationExecution.artifacts without throwing; unknown shapes are empty. */
function parseManifest(value) {
  const empty = { items: [], legacy: [], skipped: [], skippedCount: 0, secretsInRun: null, removedAt: null };
  if (Array.isArray(value)) return { ...empty, legacy: parseLegacy(value) };
  if (!isObject(value) || value.version !== MANIFEST_VERSION) return empty;
  const skipped = listOf(value.skipped).map((item) => ({ name: text(item.name, 'Unnamed artifact'), reason: text(item.reason, 'UNKNOWN') }));
  return {
    ...empty,
    items: listOf(value.items)
      .filter(isStoredArtifact)
      .map((item) => ({ ...item, name: text(item.name, 'Unnamed artifact'), testTitle: text(item.testTitle, null) })),
    skipped,
    skippedCount: Number.isSafeInteger(value.skippedCount) ? value.skippedCount : skipped.length,
    secretsInRun: typeof value.secretsInRun === 'boolean' ? value.secretsInRun : null,
    removedAt: text(value.removedAt, null),
  };
}

module.exports = { createManifest, markRemoved, parseManifest };
