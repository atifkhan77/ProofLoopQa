const BLOCK = 512;
const REGULAR_FILE = new Set(['0', '\0']);
/** PAX/GNU metadata records that may precede the file itself. */
const METADATA = new Set(['x', 'g', 'L', 'K']);

const roundUp = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

/**
 * Content of the first entry of a tar archive, or null when it is not a regular file. Links are
 * refused on purpose: untrusted code could point one at a file of the worker host.
 */
export function readSingleFile(archive: Buffer): Buffer | null {
  let offset = 0;
  while (offset + BLOCK <= archive.length) {
    const size = parseInt(archive.toString('latin1', offset + 124, offset + 136).replace(/[\0 ]+$/, ''), 8);
    const type = archive.toString('latin1', offset + 156, offset + 157);
    if (!Number.isSafeInteger(size) || size < 0) return null;
    const start = offset + BLOCK;
    if (REGULAR_FILE.has(type)) return start + size <= archive.length ? archive.subarray(start, start + size) : null;
    if (!METADATA.has(type)) return null;
    offset = start + roundUp(size);
  }
  return null;
}
