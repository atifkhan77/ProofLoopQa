import { isDeepStrictEqual } from 'node:util';

/**
 * JSON Schema subset for response checks: type, required, properties, items, enum.
 * Pure and dependency-free. Any other constraint is refused when the rule is saved, because
 * ignoring it would report a pass for something that was never checked.
 */
export const SCHEMA_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'] as const;
export type SchemaType = (typeof SCHEMA_TYPES)[number];

export interface JsonSchema {
  type?: SchemaType | SchemaType[];
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  enum?: unknown[];
}

const MAX_DEPTH = 20;
const MAX_NODES = 2000;
const MAX_ERRORS = 5;
const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description', 'default', 'examples', 'example']);

export class JsonSchemaError extends Error {}

type JsonRecord = Record<string, unknown>;
const isRecord = (v: unknown): v is JsonRecord => typeof v === 'object' && v !== null && !Array.isArray(v);
const isSchemaType = (v: unknown): v is SchemaType => (SCHEMA_TYPES as readonly unknown[]).includes(v);

function parseType(value: unknown, path: string): SchemaType | SchemaType[] {
  if (isSchemaType(value)) return value;
  if (Array.isArray(value) && value.length > 0 && value.every(isSchemaType)) return value;
  throw new JsonSchemaError(`${path}: type must be one of ${SCHEMA_TYPES.join(', ')}`);
}

function parseNode(input: unknown, path: string, depth: number, budget: { nodes: number }): JsonSchema {
  if (!isRecord(input)) throw new JsonSchemaError(`${path}: schema must be an object`);
  if (depth > MAX_DEPTH || --budget.nodes < 0) throw new JsonSchemaError('Schema is too large or nested too deeply');

  const schema: JsonSchema = {};
  for (const [keyword, value] of Object.entries(input)) {
    if (ANNOTATIONS.has(keyword)) continue;
    switch (keyword) {
      case 'type':
        schema.type = parseType(value, path);
        break;
      case 'required':
        if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
          throw new JsonSchemaError(`${path}: required must be a list of property names`);
        }
        schema.required = value;
        break;
      case 'enum':
        if (!Array.isArray(value) || value.length === 0) throw new JsonSchemaError(`${path}: enum must be a non-empty list`);
        schema.enum = value;
        break;
      case 'items':
        schema.items = parseNode(value, `${path}[]`, depth + 1, budget);
        break;
      case 'properties':
        if (!isRecord(value)) throw new JsonSchemaError(`${path}: properties must be an object`);
        schema.properties = Object.fromEntries(
          Object.entries(value).map(([name, child]) => [name, parseNode(child, `${path}.${name}`, depth + 1, budget)]),
        );
        break;
      default:
        throw new JsonSchemaError(`${path}: "${keyword}" is not supported (use type, required, properties, items, enum)`);
    }
  }
  return schema;
}

/** Validated copy without annotations; throws JsonSchemaError naming the offending location. */
export const parseJsonSchema = (input: unknown): JsonSchema => parseNode(input, '$', 0, { nodes: MAX_NODES });

const typeOf = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

const matchesType = (value: unknown, type: SchemaType): boolean =>
  type === 'integer' ? Number.isInteger(value) : typeOf(value) === type;

function check(schema: JsonSchema, value: unknown, path: string, errors: string[]): void {
  if (errors.length >= MAX_ERRORS) return;
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => matchesType(value, type))) {
      errors.push(`${path}: expected ${types.join(' or ')}, got ${value === undefined ? 'nothing' : typeOf(value)}`);
      return;
    }
  }
  if (schema.enum && !schema.enum.some((allowed) => isDeepStrictEqual(allowed, value))) {
    errors.push(`${path}: value is not one of the allowed values`);
  }
  if (schema.items && Array.isArray(value)) {
    for (let i = 0; i < value.length && errors.length < MAX_ERRORS; i++) check(schema.items, value[i], `${path}[${i}]`, errors);
  }
  if (!isRecord(value)) return;
  for (const name of schema.required ?? []) {
    if (!Object.hasOwn(value, name)) errors.push(`${path}.${name}: required property is missing`);
  }
  for (const [name, child] of Object.entries(schema.properties ?? {})) {
    if (Object.hasOwn(value, name)) check(child, value[name], `${path}.${name}`, errors);
  }
}

/** Violations with their location (at most five); empty = the value matches. */
export function validateJsonSchema(schema: JsonSchema, value: unknown): string[] {
  const errors: string[] = [];
  check(schema, value, '$', errors);
  if (value === undefined && errors.length === 0) errors.push('$: value is missing');
  return errors.slice(0, MAX_ERRORS);
}
