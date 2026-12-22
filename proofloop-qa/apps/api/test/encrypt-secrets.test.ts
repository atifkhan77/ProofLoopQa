import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptSecret, encryptSecret, VAULT_CONTEXT } from '@proofloop/shared';

interface Row {
  id: string;
  [field: string]: unknown;
}

const script = createRequire(import.meta.url)('../../../packages/prisma/scripts/encrypt-secrets.cjs') as {
  run: (prisma: unknown, options: { apply: boolean; log: (line: string) => void }) => Promise<number>;
};

/** In-memory stand-in for the three Prisma models the script uses. */
function fakeTable(rows: Row[]) {
  return {
    rows,
    findMany: vi.fn(async ({ where, take }: { where: { id: { gt: string } }; take: number }) =>
      rows.filter((row) => row.id > where.id.gt).sort((a, b) => a.id.localeCompare(b.id)).slice(0, take).map((row) => ({ ...row })),
    ),
    updateMany: vi.fn(async ({ where, data }: { where: Row; data: Record<string, unknown> }) => {
      const matches = rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
      matches.forEach((row) => Object.assign(row, data));
      return { count: matches.length };
    }),
  };
}

describe('encrypt-secrets', () => {
  let lines: string[];
  let prisma: Record<'environmentVariable' | 'projectEnvironment' | 'integration', ReturnType<typeof fakeTable>>;
  const run = (apply: boolean) => script.run(prisma, { apply, log: (line) => lines.push(line) });

  beforeEach(() => {
    lines = [];
    prisma = {
      environmentVariable: fakeTable([{ id: 'v1', value: 'plain-variable' }]),
      projectEnvironment: fakeTable([{ id: 'e1', dbConnectionString: 'postgres://u:plain-password@h/d' }, { id: 'e2', dbConnectionString: null }]),
      integration: fakeTable([{ id: 'i1', jiraApiToken: 'plain-token', webhookUrl: null }]),
    };
  });

  it('dryRun_withPlaintext_countsButWritesNothing', async () => {
    expect(await run(false)).toBe(0);
    expect(prisma.environmentVariable.updateMany).not.toHaveBeenCalled();
    expect(lines.at(-1)).toContain('3 value(s) would be encrypted');
  });

  it('apply_withPlaintext_encryptsWithTheContextOfTheField', async () => {
    expect(await run(true)).toBe(0);
    expect(decryptSecret(prisma.environmentVariable.rows[0].value as string, VAULT_CONTEXT.environmentVariable)).toBe('plain-variable');
    expect(prisma.environmentVariable.rows[0].value).not.toContain('plain');
    expect(decryptSecret(prisma.integration.rows[0].jiraApiToken as string, VAULT_CONTEXT.jiraToken)).toBe('plain-token');
    expect(prisma.integration.rows[0].webhookUrl).toBeNull();
  });

  it('apply_twice_changesNothingTheSecondTime', async () => {
    await run(true);
    const first = prisma.environmentVariable.rows[0].value;
    expect(await run(true)).toBe(0);
    expect(prisma.environmentVariable.rows[0].value).toBe(first);
  });

  it('apply_withMoreRowsThanOneBatch_encryptsAll', async () => {
    prisma.environmentVariable = fakeTable(Array.from({ length: 450 }, (_, i) => ({ id: `v${String(i).padStart(4, '0')}`, value: `plain-${i}` })));
    await run(true);
    expect(prisma.environmentVariable.rows.filter((row) => (row.value as string).startsWith('plain'))).toEqual([]);
  });

  it('apply_withValueOfAnotherKey_refusesToWrite', async () => {
    // Same effect as another key: authentication fails.
    prisma.integration.rows[0].webhookUrl = encryptSecret('x', VAULT_CONTEXT.jiraToken);
    expect(await run(true)).toBe(1);
    expect(prisma.environmentVariable.rows[0].value).toBe('plain-variable');
  });

  it('apply_whenValueChangesMeanwhile_keepsTheNewerValue', async () => {
    prisma.environmentVariable.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await run(true)).toBe(1);
    expect(lines.at(-1)).toContain('1 value(s) changed');
  });

  it('output_neverContainsValues', async () => {
    await run(false);
    await run(true);
    expect(lines.join('\n')).not.toContain('plain-');
    expect(lines.join('\n')).not.toContain('enc:v1:');
  });
});
