const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const EBML_SIGNATURE = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** The EBML header names its document type; Matroska files differ from WebM only there. */
const EBML_HEADER_BYTES = 64;
/** Control characters that text files do not contain (tab, line breaks, form feed and escape are fine). */
// eslint-disable-next-line no-control-regex
const BINARY_CONTROL = /[\u0000-\u0008\u000b\u000e-\u001a\u001c-\u001f]/;

/** Everything that may be stored. The key is the content type sent on download. */
const EXTENSIONS = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'video/webm': 'webm',
  'application/zip': 'zip',
  'text/plain': 'txt',
});

const startsWith = (content, signature) => content.subarray(0, signature.length).equals(signature);

function isText(content) {
  try {
    return !BINARY_CONTROL.test(new TextDecoder('utf-8', { fatal: true }).decode(content));
  } catch {
    return false; // not valid UTF-8
  }
}

/** Decides what a file is from its bytes alone; null when it is not on the allow list. */
function detectContent(content) {
  if (content.length === 0) return null;
  if (startsWith(content, PNG_SIGNATURE) && content.toString('latin1', 12, 16) === 'IHDR') {
    return { type: 'screenshot', contentType: 'image/png' };
  }
  if (startsWith(content, JPEG_SIGNATURE)) return { type: 'screenshot', contentType: 'image/jpeg' };
  if (startsWith(content, EBML_SIGNATURE) && content.subarray(0, EBML_HEADER_BYTES).includes('webm')) {
    return { type: 'video', contentType: 'video/webm' };
  }
  if (startsWith(content, ZIP_SIGNATURE)) {
    // Playwright traces hold "<n>-trace.trace" or "test.trace"; entry names are never compressed.
    return { type: content.includes('.trace') ? 'trace' : 'archive', contentType: 'application/zip' };
  }
  return isText(content) ? { type: 'text', contentType: 'text/plain' } : null;
}

module.exports = { detectContent, EXTENSIONS };
