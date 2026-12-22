import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/**
 * PATCH promises "omitted fields stay unchanged". Since zod 4, `.partial()` applies the default of a
 * field that is missing, which would silently overwrite the stored value. Checks every field of
 * every exported `update…Schema`, so that new modules are covered too.
 */
const DIR = path.resolve(__dirname, '../src/validations');

/** Names of the fields that get a value although the client did not send one. */
const inventedFields = (schema: z.ZodObject) =>
  Object.entries(schema.shape)
    .filter(([, field]) => z.safeParse(field, undefined).data !== undefined)
    .map(([name]) => name);

const schemas = (
  await Promise.all(
    readdirSync(DIR).map(async (file) => Object.entries((await import(path.join(DIR, file))) as Record<string, z.ZodObject>)),
  )
)
  .flat()
  .filter(([name]) => /^update\w*Schema$/.test(name));

describe('update schemas', () => {
  it('inventedFields_forPartialWithDefault_findsTheField', () => {
    expect(inventedFields(z.object({ a: z.boolean().default(false), b: z.string() }).partial())).toEqual(['a']);
  });

  it.each(schemas)('%s_withOmittedFields_inventsNoValues', (_name, schema) => {
    expect(inventedFields(schema)).toEqual([]);
  });
});
