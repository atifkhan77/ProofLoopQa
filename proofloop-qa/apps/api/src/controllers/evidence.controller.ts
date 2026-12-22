import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import { handler } from '../services/evidence/evidence-error';
import * as evidence from '../services/evidence/evidence.service';
import { listEvidenceQuerySchema } from '../validations/evidence.validation';

export const getProjectEvidence = handler(async (req, res) => {
  const { total, items } = await evidence.listEvidence(req.user!, req.params.projectId, listEvidenceQuerySchema.parse(req.query));
  res.setHeader('X-Total-Count', String(total));
  res.json(items);
});

export const getExecutionEvidence = handler(async (req, res) => {
  res.json(await evidence.getEvidence(req.user!, req.params.executionId));
});

/** The content was produced by untrusted code: no response may ever run as a page of this origin. */
function setDownloadHeaders(res: Response, file: evidence.ArtifactDownload): void {
  res.setHeader('Content-Type', file.contentType === 'text/plain' ? 'text/plain; charset=utf-8' : file.contentType);
  res.setHeader('Content-Length', String(file.sizeBytes));
  res.setHeader('Content-Disposition', `${file.inline ? 'inline' : 'attachment'}; filename="${file.fileName}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // no-transform also keeps the compression middleware from dropping Content-Length.
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
}

export const downloadArtifact = handler(async (req, res) => {
  const file = await evidence.openArtifact(req.user!, req.params.executionId, req.params.artifactId);
  setDownloadHeaders(res, file);
  await pipeline(file.content, res);
});
