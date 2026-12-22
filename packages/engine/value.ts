import { EngineError, type Span } from './api';

// Only contract and host failures can be handled by try or reply.error.
// Interpreter limitations must always abort the entire transaction.
export class Failure extends EngineError {}
export class Missing extends Failure {
  constructor() {
    super('StdError');
  }
}
export function unsupported(what: string): never {
  throw new EngineError('Unsupported ' + what);
}
export function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Failure(message);
}
export function located(e: unknown, span: Span): EngineError {
  const error =
    e instanceof EngineError
      ? e
      : new EngineError(e instanceof Error ? e.message : String(e));
  if (!error.span.end) error.span = span;
  return error;
}
export function snake(name: string) {
  return name
    .replace(/^#/, '')
    .replace(/([A-Z])/g, '_$1')
    .replace(/^_/, '')
    .toLowerCase();
}
export function record(value: any): value is Record<string, any> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Num)
  );
}
export function dictionary(): Record<string, any> {
  return Object.create(null);
}
// Enums are externally tagged on the wire. Only a variant may expose
// the fields inside its tag as direct members of the value.
const variants = new WeakSet<object>();
export function variantValue(key: string, fields: any) {
  const value = { [key]: fields };
  variants.add(value);
  return value;
}
export function isVariant(value: any) {
  return variants.has(value);
}
export function field(obj: any, key: string) {
  if (obj == null || !Object.hasOwn(obj, key) || obj instanceof Num)
    throw new Failure('Missing field ' + key);
  return obj[key];
}
export function bool(x: any): boolean {
  requireValue(typeof x === 'boolean', 'Expected a boolean');
  return x;
}
export function str(x: any): string {
  requireValue(typeof x === 'string', 'Expected a string');
  return x;
}
export function display(x: any): string {
  if (x instanceof Num || typeof x === 'string' || typeof x === 'boolean')
    return String(x);
  return unsupported('display value');
}
export function num(x: any): Num {
  requireValue(x instanceof Num, 'Expected an integer');
  return x;
}
export function index(x: any): number {
  const n = num(x);
  requireValue(
    !fixed(n.type) && n.raw >= 0 && Number.isSafeInteger(Number(n.raw)),
    'Invalid index'
  );
  return Number(n.raw);
}
function fixed(type: string) {
  return type === 'Dec' || type === 'SignedDecimal256';
}
export const scale = 10n ** 18n;
export const integral = /^(U(8|16|32|64|128|256)|Int)$/;

// Keep the width with the value across let bindings and intermediate
// expressions. A check only at save time would miss (max + 1) - 1.
export class Num {
  constructor(
    public readonly raw: bigint,
    public readonly type = 'literal'
  ) {
    const bits =
      type === 'Timestamp' || type === 'Uint64'
        ? 64
        : type === 'literal'
          ? 256
          : type === 'SignedDecimal256'
            ? 255
            : type === 'Dec'
              ? 128
              : type === 'Int'
                ? 63
                : Number(type.slice(1));
    const bound = 1n << BigInt(bits);
    requireValue(
      raw < bound &&
        raw >=
          (type === 'Int' || type === 'SignedDecimal256'
            ? -bound
            : type === 'literal'
              ? -(1n << 63n)
              : 0n),
      type + ' overflow'
    );
  }
  toString() {
    if (!fixed(this.type)) return String(this.raw);
    const magnitude = this.raw < 0n ? -this.raw : this.raw;
    const fraction = String(magnitude % scale)
      .padStart(18, '0')
      .replace(/0+$/, '');
    return (
      (this.raw < 0n ? '-' : '') +
      String(magnitude / scale) +
      (fraction ? '.' + fraction : '')
    );
  }
  toJSON() {
    return [
      'Dec',
      'SignedDecimal256',
      'Uint64',
      'U128',
      'U256',
      'Timestamp',
    ].includes(this.type) || !Number.isSafeInteger(Number(this.raw))
      ? this.toString()
      : Number(this.raw);
  }
}
export function integer(x: any, t: string): Num {
  if (x instanceof Num) {
    requireValue(!fixed(x.type), 'Expected ' + t);
    return new Num(x.raw, t);
  }
  requireValue(
    Number.isSafeInteger(x) ||
      (typeof x === 'string' && x.length <= 80 && /^-?[0-9]+$/.test(x)),
    'Expected ' + t
  );
  return new Num(BigInt(x), t);
}
export function decimal(x: any, type = 'Dec') {
  if (x instanceof Num && x.type === type) return x;
  const s = str(x);
  const signed = type === 'SignedDecimal256';
  requireValue(
    (signed ? /^-?\d{1,77}(\.\d{1,18})?$/ : /^\d{1,39}(\.\d{1,18})?$/).test(s),
    'Invalid decimal'
  );
  const [whole, fraction = ''] = s.replace(/^-/, '').split('.');
  const value = BigInt(whole) * scale + BigInt(fraction.padEnd(18, '0'));
  return new Num(s.startsWith('-') ? -value : value, type);
}
export function equal(a: any, b: any): boolean {
  if (a instanceof Num && b instanceof Num)
    return a.raw === b.raw && fixed(a.type) === fixed(b.type);
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (record(a) && record(b))
    return (
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
    );
  return a === b;
}
export function divide(a: bigint, b: bigint) {
  requireValue(b !== 0n, 'Division by zero');
  return a / b;
}
export function binary(op: string, left: any, right: any): any {
  if (op === '==' || op === '!=') return equal(left, right) === (op === '==');
  if (op === '+' && typeof left === 'string' && typeof right === 'string') {
    if (left.length + right.length > 1_000_000) unsupported('string size');
    return left + right;
  }
  const a = num(left),
    b = num(right);
  const x = a.raw,
    y = b.raw;
  const t = a.type === 'literal' ? b.type : a.type;
  if (op === '**') {
    requireValue(
      y >= 0n && y <= 0xffffffffn && !fixed(b.type),
      'Invalid exponent'
    );
    if (fixed(a.type)) unsupported('decimal power');
    if (y > 256n && x !== 0n && x !== 1n && x !== -1n)
      throw new Failure(t + ' overflow');
    return new Num(x ** y, a.type);
  }
  if (op === '*' && (a.type === 'Dec' || b.type === 'Dec'))
    return new Num((x * y) / scale, a.type === 'Dec' ? b.type : a.type);
  if (a.type !== 'literal' && b.type !== 'literal' && a.type !== b.type)
    unsupported('mixed arithmetic ' + a.type + ' ' + op + ' ' + b.type);
  if (op === '*' && t === 'SignedDecimal256' && a.type === b.type)
    return new Num((x * y) / scale, t);
  if (fixed(t) && (a.type !== t || b.type !== t))
    unsupported('mixed decimal arithmetic');
  if (t !== 'literal') {
    new Num(x, t);
    new Num(y, t);
  }
  switch (op) {
    case '<':
      return x < y;
    case '>':
      return x > y;
    case '<=':
      return x <= y;
    case '>=':
      return x >= y;
    case '+':
      return new Num(x + y, t);
    case '-':
      return new Num(x - y, t);
    case '*':
      return new Num(x * y, t);
    case '/':
      return new Num(divide(fixed(t) ? x * scale : x, y), t);
    case '%':
      requireValue(y !== 0n, 'Division by zero');
      return new Num(x % y, t);
    default:
      return unsupported('operator ' + op);
  }
}
export function copy(x: any): any {
  if (Array.isArray(x)) return x.map(copy);
  if (!record(x)) return x;
  const result = dictionary();
  for (const [key, val] of Object.entries(x)) result[key] = copy(val);
  if (isVariant(x)) variants.add(result);
  return result;
}
export function json(x: any): any {
  return x === undefined ? null : JSON.parse(JSON.stringify(x));
}
export function encodeBytes(bytes: Uint8Array) {
  let result = '';
  for (const byte of bytes) result += String.fromCharCode(byte);
  return btoa(result);
}
export function encodeJSON(value: any) {
  // JSON.stringify calls Num.toJSON, whose safe public representation
  // quotes large U64s. Rust's Binary message must contain integer tokens.
  function wire(v: any): string {
    if (v instanceof Num && ['U64', 'Int'].includes(v.type))
      return v.toString();
    if (Array.isArray(v)) return '[' + v.map(wire).join(',') + ']';
    if (record(v))
      return (
        '{' +
        Object.keys(v)
          .map((k) => JSON.stringify(k) + ':' + wire(v[k]))
          .join(',') +
        '}'
      );
    return JSON.stringify(v);
  }
  return encodeBytes(new TextEncoder().encode(wire(value)));
}
export function bytes(text: string) {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    throw new Failure('Invalid Binary');
  }
}
export function decodeJSON(text: string) {
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes(text)),
      (_k, v, context?: { source?: string }) => {
        if (typeof v === 'number' && !Number.isSafeInteger(v)) {
          if (context?.source && /^-?\d+$/.test(context.source))
            return context.source;
          unsupported('lossy Binary number');
        }
        return v;
      }
    );
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw new Failure('Invalid JSON message');
  }
}
