import { randomUUID } from 'node:crypto';
import { createManifest, detectContent, LocalEvidenceStore, type StoredArtifact } from '@proofloop/evidence-engine';
import { prisma, type Prisma } from '@proofloop/prisma';

/** Same directory as the API and the worker: scripts/e2e.mjs sets EVIDENCE_STORAGE_DIR for all of them. */
export const evidenceStore = new LocalEvidenceStore();

/** 1x1 pixel PNG. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** Only the parts the type detection looks at; nothing in these tests opens it. */
export const TRACE = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('0-trace.trace'), Buffer.from([0, 255])]);

export interface SeedFile {
  name: string;
  content: Buffer;
  testTitle?: string;
}

export async function storeFiles(executionId: string, files: SeedFile[]): Promise<StoredArtifact[]> {
  const items: StoredArtifact[] = [];
  for (const { name, content, testTitle = null } of files) {
    const detected = detectContent(content);
    if (!detected) throw new Error(`Seed file ${name} has an unsupported type`);
    const id = randomUUID();
    items.push({ id, name, ...detected, ...(await evidenceStore.save(executionId, id, detected.contentType, content)), testTitle });
  }
  return items;
}

type RunData = Omit<Prisma.AutomationExecutionUncheckedCreateInput, 'status' | 'trigger'> & { status?: string };

/** A run as the worker leaves it: files in the store and their manifest in the row. It ended just now, so retention keeps it. */
export async function seedRun(data: RunData, files: SeedFile[] = [], secretsInRun = false) {
  const run = await prisma.automationExecution.create({ data: { status: 'FAILED', trigger: 'MANUAL', endTime: new Date(), ...data } });
  if (files.length === 0) return { run, items: [] };
  const items = await storeFiles(run.id, files);
  const artifacts = createManifest({ items, skipped: [], skippedCount: 0, secretsInRun });
  return { run: await prisma.automationExecution.update({ where: { id: run.id }, data: { artifacts } }), items };
}
