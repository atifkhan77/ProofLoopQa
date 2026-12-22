import type { JsonSchema, SchemaType } from './json-schema';
import { SCHEMA_TYPES } from './json-schema';

/**
 * Local `$ref` resolution, sample values and response schemas for an OpenAPI 3 document.
 * Hostile input is expected: references can be cyclic, or fan out exponentially without being
 * cyclic, so every walk is bounded by a depth and by one node budget for the whole document.
 */
export type JsonRecord = Record<string, unknown>;
export const isRecord = (v: unknown): v is JsonRecord => typeof v === 'object' && v !== null && !Array.isArray(v);

const MAX_DEPTH = 8;
const NODE_BUDGET = 30_000;
const MAX_REF_HOPS = 20;

export class OpenApiDocument {
  readonly warnings = new Set<string>();
  private budget = NODE_BUDGET;
  private readonly pointers = new Map<string, unknown>();

  constructor(readonly root: JsonRecord) {}

  /** Follows local references. Remote ones are never fetched: null + a warning. */
  resolve(node: unknown): JsonRecord | null {
    let current = node;
    for (let hop = 0; hop < MAX_REF_HOPS; hop++) {
      if (!isRecord(current)) return null;
      const ref = current.$ref;
      if (typeof ref !== 'string') return current;
      if (!ref.startsWith('#/')) {
        this.warnings.add(`External reference ${ref.slice(0, 200)} was not loaded`);
        return null;
      }
      current = this.lookup(ref);
      if (current === undefined) {
        this.warnings.add(`Reference ${ref.slice(0, 200)} does not exist`);
        return null;
      }
    }
    this.warnings.add('A reference points to itself');
    return null;
  }

  private lookup(pointer: string): unknown {
    if (!this.pointers.has(pointer)) this.pointers.set(pointer, this.walk(pointer));
    return this.pointers.get(pointer);
  }

  private walk(pointer: string): unknown {
    let current: unknown = this.root;
    for (const raw of pointer.slice(2).split('/')) {
      const key = decodePointer(raw);
      if (typeof current !== 'object' || current === null || !Object.hasOwn(current, key)) return undefined;
      current = (current as JsonRecord)[key];
    }
    return current;
  }

  private isExhausted(): boolean {
    if (this.budget > 0) return false;
    this.warnings.add('The document is very large; some examples and schemas were shortened');
    return true;
  }

  private spend(depth: number): boolean {
    if (this.isExhausted()) return false;
    this.budget--;
    return depth <= MAX_DEPTH;
  }

  /** Converts each property; stops when the budget is used up, so a wide object cannot outrun it. */
  private mapProperties<T>(properties: unknown, skip: 'readOnly' | 'writeOnly', convert: (child: unknown) => T): Record<string, T> {
    const result: [string, T][] = [];
    for (const [name, child] of Object.entries(isRecord(properties) ? properties : {})) {
      if (this.isExhausted()) break;
      if (this.resolve(child)?.[skip] !== true) result.push([name, convert(child)]);
    }
    return Object.fromEntries(result);
  }

  /** Example value for a schema; null where nothing can be derived. */
  sample(node: unknown, depth = 0): unknown {
    if (!this.spend(depth)) return null;
    const schema = this.resolve(node);
    if (!schema) return null;
    if (schema.example !== undefined) return schema.example;
    if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0];
    if (schema.default !== undefined) return schema.default;
    if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
    if (schema.const !== undefined) return schema.const;
    const alternative = firstOf(schema.oneOf) ?? firstOf(schema.anyOf);
    if (alternative !== undefined) return this.sample(alternative, depth + 1);
    if (Array.isArray(schema.allOf)) return this.sampleAllOf(schema, depth);
    return this.sampleByType(schema, depth);
  }

  private sampleAllOf(schema: JsonRecord, depth: number): unknown {
    const samples = [...(schema.allOf as unknown[]), { ...schema, allOf: undefined }].map((part) => this.sample(part, depth + 1));
    const objects = samples.filter(isRecord);
    return objects.length > 0 ? Object.fromEntries(objects.flatMap((o) => Object.entries(o))) : (samples[0] ?? null);
  }

  private sampleByType(schema: JsonRecord, depth: number): unknown {
    switch (primaryType(schema)) {
      case 'object':
        return this.mapProperties(schema.properties, 'readOnly', (child) => this.sample(child, depth + 1));
      case 'array':
        return depth >= MAX_DEPTH ? [] : [this.sample(schema.items, depth + 1)];
      case 'integer':
      case 'number':
        return typeof schema.minimum === 'number' ? schema.minimum : 0;
      case 'boolean':
        return true;
      case 'string':
        return sampleString(schema.format);
      default:
        return null;
    }
  }

  /**
   * The supported subset (type, required, properties, items, enum) of a response schema.
   * Whatever cannot be expressed becomes "anything", so an imported rule is never too strict.
   */
  toSubset(node: unknown, depth = 0): JsonSchema {
    if (!this.spend(depth)) return {};
    const schema = this.resolve(node);
    if (!schema || schema.oneOf || schema.anyOf || schema.not) return {};
    if (Array.isArray(schema.allOf)) return this.mergeAllOf(schema, depth);

    const nullable = schema.nullable === true;
    const result: JsonSchema = {};
    const types = declaredTypes(schema);
    if (types.length > 0) {
      const all = nullable && !types.includes('null') ? [...types, 'null' as const] : types;
      result.type = all.length === 1 ? all[0] : all;
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      result.enum = nullable && !schema.enum.includes(null) ? [...schema.enum, null] : schema.enum;
    }
    if (schema.items !== undefined) result.items = this.toSubset(schema.items, depth + 1);
    if (isRecord(schema.properties)) {
      result.properties = this.mapProperties(schema.properties, 'writeOnly', (child) => this.toSubset(child, depth + 1));
    }
    const required = stringList(schema.required).filter((name) => !this.isWriteOnly(schema.properties, name));
    if (required.length > 0) result.required = required;
    return result;
  }

  private isWriteOnly(properties: unknown, name: string): boolean {
    return isRecord(properties) && Object.hasOwn(properties, name) && this.resolve(properties[name])?.writeOnly === true;
  }

  private mergeAllOf(schema: JsonRecord, depth: number): JsonSchema {
    const parts = [...(schema.allOf as unknown[]), { ...schema, allOf: undefined }].map((part) => this.toSubset(part, depth + 1));
    // `nullable` inside one part does not make the combination nullable; leave the type open then.
    const type = parts.some((p) => Array.isArray(p.type)) ? undefined : parts.find((p) => p.type !== undefined)?.type;
    const properties = Object.fromEntries(parts.flatMap((p) => Object.entries(p.properties ?? {})));
    const required = [...new Set(parts.flatMap((p) => p.required ?? []))];
    return {
      ...(type ? { type } : {}),
      ...(Object.keys(properties).length > 0 ? { properties } : {}),
      ...(required.length > 0 ? { required } : {}),
    };
  }
}

function decodePointer(segment: string): string {
  const unescaped = segment.replace(/~1/g, '/').replace(/~0/g, '~');
  try {
    return decodeURIComponent(unescaped);
  } catch {
    return unescaped; // a literal "%" that is not an escape
  }
}

const firstOf = (value: unknown): unknown => (Array.isArray(value) ? value[0] : undefined);
const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);

/** OpenAPI 3.0 has one type, 3.1 also a list. */
function declaredTypes(schema: JsonRecord): SchemaType[] {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return types.filter((t): t is SchemaType => (SCHEMA_TYPES as readonly unknown[]).includes(t));
}

function primaryType(schema: JsonRecord): SchemaType | undefined {
  const declared = declaredTypes(schema).find((t) => t !== 'null');
  if (declared) return declared;
  if (isRecord(schema.properties)) return 'object';
  return schema.items !== undefined ? 'array' : undefined;
}

const STRING_SAMPLES: Record<string, string> = {
  date: '2024-01-01',
  'date-time': '2024-01-01T00:00:00Z',
  email: 'user@example.com',
  uuid: '00000000-0000-4000-8000-000000000000',
  uri: 'https://example.com',
};
const sampleString = (format: unknown): string =>
  typeof format === 'string' && Object.hasOwn(STRING_SAMPLES, format) ? STRING_SAMPLES[format] : 'string';
