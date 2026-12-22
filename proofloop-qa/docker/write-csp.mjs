/**
 * Fills the Content-Security-Policy into the nginx configuration at image build time.
 *
 *   node write-csp.mjs <built index.html> <nginx template> <output>
 *
 * Inline scripts (the theme script in index.html) are allowed by the hash of what was really
 * built, so 'unsafe-inline' is not needed for scripts and an edited script cannot be forgotten.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function inlineScriptHashes(html) {
  const scripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  // Browsers hash the parsed text, in which CRLF is already LF.
  return scripts.map(([, body]) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`);
}

export const buildPolicy = (html) =>
  [
    "default-src 'self'",
    ["script-src 'self'", ...inlineScriptHashes(html)].join(' '),
    // Radix UI and Recharts write style elements and attributes at run time.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [htmlFile, template, output] = process.argv.slice(2);
  const nginx = fs.readFileSync(template, 'utf8');
  if (!nginx.includes('"__CSP__"')) throw new Error(`${template} has no "__CSP__" placeholder`);
  fs.writeFileSync(output, nginx.replace('"__CSP__"', () => `"${buildPolicy(fs.readFileSync(htmlFile, 'utf8'))}"`));
}
