import { Attribute, Block, ValueType, writable } from './catalog';

export class Expression {
  constructor(readonly code: string) {}
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Expression);
}

export const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const identifier = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export function literal(value: string): string {
  const escaped = value.replace(/[$%](?=\{)/g, (marker) => marker + marker);
  return JSON.stringify(escaped).replace(/\\b|\\f/g, (sequence, offset, string) => {
    let slashes = 0;
    while (string[offset - slashes - 1] === '\\') slashes++;
    return slashes % 2 ? sequence : sequence === '\\b' ? '\\u0008' : '\\u000c';
  });
}

export function expression(value: unknown): string {
  if (value instanceof Expression) return value.code;
  if (typeof value === 'string') return literal(value);
  if (typeof value === 'boolean' || value === null || (typeof value === 'number' && Number.isFinite(value))) return String(value);
  if (Array.isArray(value)) return '[' + value.map(expression).join(', ') + ']';
  if (record(value)) {
    return '{ ' + Object.keys(value).sort().map((key) => literal(key) + ' = ' + expression(value[key])).join(', ') + ' }';
  }
  throw new Error('Expected a JSON value');
}

function matches(value: unknown, type: ValueType | undefined): boolean {
  if (value instanceof Expression || value === null || !type || type === 'dynamic') return true;
  if (typeof type === 'string') return typeof value === (type === 'bool' ? 'boolean' : type) && (type !== 'number' || Number.isFinite(value));
  const [kind, shape] = type;
  if (kind === 'list' || kind === 'set') return Array.isArray(value) && value.every((item) => matches(item, shape as ValueType));
  if (kind === 'map') return record(value) && Object.values(value).every((item) => matches(item, shape as ValueType));
  if (kind === 'tuple') {
    const items = shape as ValueType[];
    return Array.isArray(value) && value.length === items.length && items.every((item, index) => matches(value[index], item));
  }
  if (kind === 'object') {
    const fields = shape as Record<string, ValueType>;
    return record(value) && Object.keys(fields).every((key) => own(value, key) && matches(value[key], fields[key]))
      && Object.keys(value).every((key) => own(fields, key));
  }
  return false;
}

function items(mode: string, value: unknown, path: string): [string | undefined, unknown][] {
  if (mode === 'single' || mode === 'group') return [[undefined, value]];
  if (mode === 'map' && record(value)) return Object.keys(value).sort().map((key) => [key, value[key]]);
  if ((mode === 'list' || mode === 'set') && Array.isArray(value)) return value.map((item) => [undefined, item]);
  throw new Error(path + ' must be a ' + mode);
}

function validateAttribute(value: unknown, schema: Attribute, path: string) {
  if (value instanceof Expression || value === null) return;
  if (!matches(value, schema.type)) throw new Error(path + ' has the wrong value type');
  if (schema.nested) {
    for (const [key, item] of items(schema.nested.mode, value, path)) {
      body(schema.nested, item, key === undefined ? path : path + '.' + key, '');
    }
  }
}

export function body(schema: Block, value: unknown, path: string, indent = '  '): string {
  if (!record(value)) throw new Error(path + ' must be an object');
  const lines = [];
  for (const key of Object.keys(value).sort()) {
    if (!identifier.test(key)) throw new Error(path + ' contains an invalid field name');
    const field = path + '.' + key;
    const item = value[key];
    if (own(schema.attributes, key)) {
      const attribute = schema.attributes[key];
      if (!writable(attribute)) throw new Error(field + ' is read-only');
      validateAttribute(item, attribute, field);
      lines.push(indent + key + ' = ' + expression(item));
    } else if (own(schema.blocks, key)) {
      const block = schema.blocks[key];
      const entries = items(block.mode, item, field);
      if ((block.min !== undefined && entries.length < block.min) || (block.max !== undefined && entries.length > block.max)) {
        throw new Error(field + ' has an invalid number of blocks');
      }
      for (const [label, entry] of entries) {
        lines.push(indent + key + (label === undefined ? '' : ' ' + literal(label)) + ' {');
        lines.push(body(block, entry, field, indent + '  '), indent + '}');
      }
    } else {
      throw new Error(field + ' is unknown');
    }
  }
  for (const [key, attribute] of Object.entries(schema.attributes)) {
    if (attribute.required && (!own(value, key) || value[key] === null)) throw new Error(path + '.' + key + ' is required');
  }
  for (const [key, block] of Object.entries(schema.blocks)) {
    if (block.min && !own(value, key)) throw new Error(path + '.' + key + ' is required');
  }
  return lines.filter(Boolean).join('\n');
}

