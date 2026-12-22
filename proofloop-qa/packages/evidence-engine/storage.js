const { createHash, randomBytes } = require('node:crypto');
const { promises: fs } = require('node:fs');
const path = require('node:path');
const { EXTENSIONS } = require('./content');

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DEFAULT_ROOT = path.resolve(__dirname, '../../storage/evidence');

const isEvidenceId = (value) => typeof value === 'string' && UUID.test(value);
const isMissing = (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR';
const evidenceRoot = (env = process.env) => path.resolve(env.EVIDENCE_STORAGE_DIR || DEFAULT_ROOT);

class EvidenceIntegrityError extends Error {
  constructor() {
    super('Stored evidence file does not match its recorded checksum');
    this.name = 'EvidenceIntegrityError';
  }
}

async function hashOf(handle) {
  const hash = createHash('sha256');
  for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
  return hash.digest('hex');
}

/** Files on the local disk: <root>/<execution id>/<artifact id>.<extension>. */
class LocalEvidenceStore {
  constructor(root = evidenceRoot()) {
    this.root = path.resolve(root);
    if (this.root === path.parse(this.root).root) throw new Error('EVIDENCE_STORAGE_DIR must not be a filesystem root');
  }

  #inside(...segments) {
    const target = path.resolve(this.root, ...segments);
    if (!target.startsWith(this.root + path.sep)) throw new Error('Evidence path is outside the storage root');
    return target;
  }

  #directory(executionId) {
    if (!isEvidenceId(executionId)) throw new Error('Invalid execution id');
    return this.#inside(executionId);
  }

  #file(executionId, artifactId, contentType) {
    const extension = Object.hasOwn(EXTENSIONS, contentType) ? EXTENSIONS[contentType] : null;
    if (!isEvidenceId(artifactId) || !extension) throw new Error('Invalid artifact id or content type');
    this.#directory(executionId);
    return this.#inside(executionId, `${artifactId}.${extension}`);
  }

  /** Written under a temporary name first: a crash never leaves a half file under the final name. */
  async save(executionId, artifactId, contentType, content) {
    const target = this.#file(executionId, artifactId, contentType);
    const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`;
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    try {
      const handle = await fs.open(temporary, 'wx', 0o600);
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temporary, target);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    return { sizeBytes: content.length, sha256: createHash('sha256').update(content).digest('hex') };
  }

  /**
   * Read stream of a stored file, or null when it is gone. Size and hash are checked first, on the
   * same open file that is then streamed, so it cannot be swapped in between.
   */
  async open(executionId, { id, contentType, sizeBytes, sha256 }) {
    const file = this.#file(executionId, id, contentType);
    let handle;
    try {
      // A link planted in the storage must not lead out of it.
      const [real, realRoot] = await Promise.all([fs.realpath(file), fs.realpath(this.root)]);
      if (!real.startsWith(realRoot + path.sep)) return null;
      handle = await fs.open(real, 'r');
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    try {
      if ((await handle.stat()).size !== sizeBytes || (await hashOf(handle)) !== sha256) throw new EvidenceIntegrityError();
      return handle.createReadStream({ start: 0 }); // closes the file at the end or when destroyed
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  async remove(executionId, artifactId, contentType) {
    await fs.rm(this.#file(executionId, artifactId, contentType), { force: true });
  }

  async removeExecution(executionId) {
    await fs.rm(this.#directory(executionId), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }

  /** Directories that belong to a run. Anything else in the root (files, links, other names) is not ours. */
  async listExecutions() {
    let entries;
    try {
      entries = await fs.readdir(this.root, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    const executions = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !isEvidenceId(entry.name)) continue;
      try {
        executions.push({ executionId: entry.name, modifiedAt: (await fs.stat(this.#directory(entry.name))).mtime });
      } catch (error) {
        if (!isMissing(error)) throw error; // removed by another worker in the meantime
      }
    }
    return executions;
  }
}

module.exports = { LocalEvidenceStore, EvidenceIntegrityError, evidenceRoot, isEvidenceId };
