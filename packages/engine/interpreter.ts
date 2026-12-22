import { sha256 } from '@noble/hashes/sha2.js';
import { protobuf } from './protobuf';
import type * as A from '../compiler/src/ast';
import { EngineError, type Event, type TraceStep } from './api';
import {
  Program,
  entryName,
  ident,
  typeName,
  type Entry,
  type Slot,
} from './program';
import {
  type Context,
  type Outgoing,
  type Argument,
  bind,
  outgoing,
  queryCall,
  makeEvent,
} from './messages';
import {
  binary,
  bool,
  bytes,
  copy,
  decimal,
  decodeJSON,
  dictionary,
  display,
  divide,
  encodeJSON,
  encodeBytes,
  equal,
  Failure,
  field,
  index,
  integer,
  integral,
  json,
  located,
  Missing,
  Num,
  num,
  record,
  requireValue,
  scale,
  snake,
  str,
  unsupported,
  isVariant,
  variantValue,
} from './value';

class Returned {
  constructor(readonly value: any) {}
}

type Scope = Record<string, any>;
type Binding =
  | A.LetIdentStmt
  | A.LetStructStmt
  | A.LetTupleStmt
  | A.ConstIdentStmt
  | A.ConstStructStmt
  | A.ConstTupleStmt
  | A.ForIdentStmt
  | A.ForStructStmt
  | A.ForTupleStmt;
type Assignment = A.MemberAssignStmt | A.IndexAssignStmt | A.AssignStmt;
type Reference = { root: string; keys: any[] };
type StoragePath = { slot: Slot; keys: string[] };

function reference(expr: A.Expr, evaluate: (x: A.Expr) => any): Reference {
  const keys: any[] = [];
  while (expr.$kind === 'DotExpr' || expr.$kind === 'IndexExpr') {
    keys.unshift(expr.$kind === 'DotExpr' ? expr.memberName.value : expr.index);
    expr = expr.obj;
  }
  if (!ident(expr)) unsupported('assignment target');
  return {
    root: ident(expr),
    keys: keys.map((k) => (typeof k === 'string' ? k : evaluate(k))),
  };
}

function selfMember(e: A.Expr) {
  return e.$kind === 'DotExpr' && ident(e.obj) === '$state';
}
function readMember(x: any, key: string) {
  if (isVariant(x)) return field(Object.values(x)[0], key);
  if (!record(x)) unsupported('member ' + key);
  return field(x, key);
}
function asKey(v: any): string {
  return typeof v === 'string' ? v : String(index(v));
}
function list(x: any): any[] {
  requireValue(Array.isArray(x), 'Expected a list');
  return x;
}

// A frame owns its local scopes. Helpers share the caller's response and
// storage. Contract messages wait until the current entry point has returned.
class Frame {
  private scopes: Scope[] = [];
  private step!: TraceStep;
  private context: Scope = dictionary();
  private program: Program;
  private label = '';
  readonly queue: Outgoing[] = [];
  readonly events: Event[] = [];
  data: string | null = null;

  constructor(private ctx: Context) {
    this.program = ctx.program;
    const {
      address,
      host: { block },
      sender,
      funds,
      reply,
    } = ctx;
    this.context.$env = {
      contract: { address },
      block: {
        height: integer(block.height, 'U64'),
        time: new Num(BigInt(block.time) * 1_000_000_000n, 'Timestamp'),
        chain_id: block.chainId,
      },
    };
    if (sender !== undefined)
      this.context.$info = {
        sender,
        funds: (funds ?? []).map((c) => this.program.named('Coin', c, true)),
      };
    if (reply) {
      this.context.$id = integer(reply.id, 'U64');
      if (reply.error !== undefined) this.context.$error = reply.error;
      else {
        this.context.$data = reply.data ?? '';
        this.context.$events = reply.events;
      }
    }
  }
  env() {
    return this.context.$env;
  }
  invoke(entry: Entry | A.InlineReply, params: Scope) {
    this.label = entry.$kind === 'InlineReply' ? 'reply' : entryName(entry);
    this.scopes = [params];
    this.begin(entry);
    try {
      this.block(entry.body);
      if (entry.$kind === 'QueryDefn')
        throw new Failure('Query did not return a value');
    } catch (e) {
      if (!(e instanceof Returned)) throw e;
      if (entry.$kind === 'QueryDefn')
        return this.program.cast(e.value, entry.returnTy);
      if (e.value !== null) unsupported('non-query return value');
    }
    return null;
  }

  private locals() {
    return json(Object.assign(dictionary(), ...this.scopes));
  }
  private begin(node: A.AstNode) {
    const { host, depth, address } = this.ctx;
    host.tick(depth);
    this.step = {
      address,
      handler: this.label,
      kind: node.$kind,
      depth,
      span: this.program.span(node),
      locals: this.locals(),
      diff: [],
      events: [],
      messages: [],
    };
    host.trace.push(this.step);
    return this.step;
  }
  private block(body: A.Block, locals: Scope = dictionary()): any {
    this.scopes.push(locals);
    try {
      let result = null;
      for (const stmt of body.stmts.toArray()) {
        const prev = this.step;
        const at = this.ctx.host.trace.length;
        const step = this.begin(stmt);
        try {
          result = this.statement(stmt);
        } catch (e) {
          if (e instanceof Returned) throw e;
          const error = located(e, step.span);
          step.error = error.message;
          throw error;
        } finally {
          step.locals = this.locals();
          // A helper or smart query on the right-hand side finishes before
          // this statement commits its write. Keep diffs in execution order.
          const trace = this.ctx.host.trace;
          if (
            trace.length > at + 1 &&
            (step.diff.length || step.messages.length || step.events.length)
          ) {
            trace.splice(at, 1);
            trace.push(step);
          }
          this.step = prev;
        }
      }
      return result;
    } finally {
      this.scopes.pop();
    }
  }
  private lookup(name: string): any {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (Object.hasOwn(this.scopes[i], name)) return this.scopes[i][name];
    }
    if (Object.hasOwn(this.context, name)) return this.context[name];
    if (name === '$state') return this.ctx.state;
    if (name === '$res' && !this.ctx.readOnly)
      return {
        data: this.data,
        events: this.events.filter((e) => e.type !== 'wasm'),
        attributes:
          this.events.find((e) => e.type === 'wasm')?.attributes.slice(1) ?? [],
        msgs: this.queue.map((q) => q.message),
      };
    const d = this.program.defs.get(name);
    if (d?.$kind === 'ConstIdentStmt')
      return this.program.cast(this.eval(d.value), d.ty);
    return unsupported('identifier ' + name);
  }
  private declare(s: Binding, v: any, scope: Scope) {
    if ('name' in s) scope[s.name.value] = copy(v);
    else if ('names' in s) {
      requireValue(
        list(v).length === s.names.length,
        'Invalid destructuring length'
      );
      s.names.forEach((name, i) => (scope[name.value] = copy(v[i])));
    } else
      s.bindings.forEach((b) => {
        const name = b.name.value;
        scope[b.alias?.value ?? name] = copy(
          v === this.ctx.state ? this.load(name) : readMember(v, name)
        );
      });
  }
  private writable() {
    if (this.ctx.readOnly)
      throw new EngineError('Queries cannot change state or send messages');
  }
  private statement(s: A.Stmt): any {
    switch (s.$kind) {
      case 'LetIdentStmt':
      case 'LetStructStmt':
      case 'LetTupleStmt':
      case 'ConstIdentStmt':
      case 'ConstStructStmt':
      case 'ConstTupleStmt': {
        const v = this.eval(s.value);
        this.declare(
          s,
          s.ty ? this.program.cast(v, s.ty) : v,
          this.scopes.at(-1)!
        );
        break;
      }
      case 'MemberAssignStmt':
      case 'IndexAssignStmt':
      case 'AssignStmt':
        this.assign(s);
        break;
      case 'IfStmt': {
        const branch = bool(this.eval(s.pred)) ? s.thenBody : s.elseBody;
        if (branch) this.block(branch);
        break;
      }
      case 'ForIdentStmt':
      case 'ForStructStmt':
      case 'ForTupleStmt': {
        for (const item of copy(list(this.eval(s.iter)))) {
          const locals = dictionary();
          this.declare(s, item, locals);
          this.block(s.body, locals);
        }
        break;
      }
      case 'ReturnStmt':
        throw new Returned(this.eval(s.value));
      case 'FailStmt':
        this.fail(s.value);
      case 'EmitStmt':
        this.emit(s.value);
        break;
      case 'ExprStmt': {
        const v = this.eval(s.value);
        return s.semi ? null : v;
      }
      case 'ExecStmt':
      case 'DelegateExecStmt':
      case 'SendStmt':
      case 'AnnotStmt': {
        this.writable();
        const message = outgoing(this.ctx, s, this.eval);
        this.queue.push({ message, span: this.program.span(s) });
        this.step.messages.push(message);
        break;
      }
      default:
        unsupported(s.$kind);
    }
    return null;
  }

  private slot(name: string) {
    const s = this.program.slots.get(name);
    if (!s) unsupported('storage field ' + name);
    return s;
  }
  private load(name: string, key?: any): any {
    const s = this.slot(name);
    name = s.namespace;
    const value = Object.hasOwn(this.ctx.state, name)
      ? this.ctx.state[name]
      : undefined;
    if (s.$kind === 'StateMapDefn') {
      if (key === undefined) unsupported('unindexed storage map');
      const k = this.program.mapKey(s, key);
      if (!value || !Object.hasOwn(value, k)) throw new Missing();
      return s.keyAnnotation === 'legacy'
        ? this.program.cast(json(value[k]), s.ty, true)
        : value[k];
    }
    if (value === undefined) throw new Missing();
    return s.keyAnnotation === 'legacy'
      ? this.program.cast(json(value), s.ty, true)
      : value;
  }
  private path(keys: any[]): StoragePath {
    const slot = this.slot(keys[0]);
    if (slot.$kind === 'StateMapDefn') {
      if (keys.length < 2) unsupported('unindexed storage map');
      keys[1] = this.program.mapKey(slot, keys[1]);
    }
    keys[0] = slot.namespace;
    return { slot, keys: keys.map(asKey) };
  }
  private write({ slot, keys }: StoragePath, op: string, value: any) {
    this.writable();
    requireValue(slot.keyAnnotation !== 'legacy', 'Read-only storage');
    const mapped = slot.$kind === 'StateMapDefn';
    const state = this.ctx.state,
      name = keys[0];
    const container = mapped
      ? Object.hasOwn(state, name)
        ? state[name]
        : dictionary()
      : state;
    const key = mapped ? keys[1] : name;
    const rest = keys.slice(mapped ? 2 : 1);
    const exists = Object.hasOwn(container, key);
    const saved = exists ? container[key] : undefined;
    if (slot.snapshot)
      this.ctx.host.checkpoint(
        JSON.stringify([this.ctx.address, name, mapped ? key : null]),
        saved ?? null
      );
    let before = saved,
      after;
    if (op === 'remove') {
      if (rest.length) unsupported('nested remove');
      delete container[key];
      if (mapped && !Object.keys(container).length) delete state[name];
    } else {
      let next = value;
      if (rest.length) {
        if (!exists) throw new Missing();
        next = copy(saved);
        const dest = rest.slice(0, -1).reduce((a, k) => field(a, k), next);
        const last = rest.at(-1)!;
        before = field(dest, last);
        dest[last] = op === '=' ? value : binary(op[0], before, value);
      } else if (op !== '=') {
        if (!exists && !mapped) throw new Missing();
        next = binary(
          op[0],
          exists ? saved : this.program.cast(new Num(0n), slot.ty),
          value
        );
      }
      const typed = this.program.cast(next, slot.ty);
      if (mapped) state[name] = container;
      container[key] = typed;
      after = rest.reduce((a, k) => field(a, k), typed);
    }
    this.step.diff.push({
      address: this.ctx.address,
      path: keys,
      before: json(before),
      after: json(after),
    });
  }
  private assign(s: Assignment) {
    const ref =
      s.$kind === 'AssignStmt'
        ? { root: s.name.value, keys: [] }
        : reference(s.obj, this.eval);
    if (s.$kind === 'MemberAssignStmt') ref.keys.push(s.memberName.value);
    if (s.$kind === 'IndexAssignStmt') ref.keys.push(this.eval(s.index));
    const value = this.eval(s.value);
    if (ref.root === '$state')
      return this.write(this.path(ref.keys), s.assignOp, value);
    if (
      ref.root === '$res' &&
      ref.keys.length === 1 &&
      ref.keys[0] === 'data' &&
      s.assignOp === '='
    ) {
      this.writable();
      if (value !== null) bytes(str(value));
      this.data = value;
      return;
    }
    for (const scope of [...this.scopes].reverse()) {
      if (!Object.hasOwn(scope, ref.root)) continue;
      const keys = [ref.root, ...ref.keys.map(asKey)];
      const obj = keys.slice(0, -1).reduce((a, k) => field(a, k), scope);
      const key = keys.at(-1)!;
      const old = field(obj, key);
      const v = s.assignOp === '=' ? value : binary(s.assignOp[0], old, value);
      obj[key] =
        old instanceof Num && integral.test(old.type)
          ? integer(v, old.type)
          : copy(v);
      return;
    }
    unsupported('assignment to ' + ref.root);
  }
  private args(e: A.CallExpr): Argument[] {
    return e.args.map((a) => ({
      name: a.name?.value,
      value: this.eval(a.value),
    }));
  }
  private fail(e: A.Expr): never {
    if (e.$kind === 'CallExpr') {
      const name = ident(e.fn);
      const d = this.program.defs.get(name);
      if (d?.$kind === 'ErrorDefn') {
        const fields = d.fields.toArray();
        this.program.params(
          fields,
          bind(
            this.args(e),
            fields.map((f) => f.name.value)
          )
        );
        throw new Failure(name);
      }
    }
    throw new Failure(str(this.eval(e)));
  }
  private emit(e: A.Expr) {
    this.writable();
    if (e.$kind !== 'CallExpr') unsupported('event expression');
    const name = ident(e.fn);
    const d = this.program.defs.get(name);
    if (name !== 'event' && d?.$kind !== 'EventDefn')
      unsupported('event ' + name);
    const args = this.args(e);
    const names =
      d?.$kind === 'EventDefn'
        ? d.fields.map((f) => f.name.value)
        : args.map((a) => a.name ?? '');
    const fields = bind(args, names);
    // Match visitEmitStmt's event naming, including consecutive capitals.
    const tag = name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
    requireValue(tag.length >= 2, 'Event type too short: ' + tag);
    const type = name === 'event' ? 'wasm' : 'wasm-' + tag;
    if (type === 'wasm' && !args.length) return;
    const event = makeEvent(type, { _contract_address: this.ctx.address });
    for (const [key, x] of Object.entries(fields)) {
      const value = display(x);
      requireValue(
        key.trim() && !key.startsWith('_') && value.trim(),
        'Invalid event attribute'
      );
      event.attributes.push({ key, value });
    }
    this.step.events.push(json(event));
    if (type === 'wasm') {
      if (this.events[0]?.type === 'wasm')
        this.events[0].attributes.push(...event.attributes.slice(1));
      else this.events.unshift(event);
    } else this.events.push(event);
  }

  private eval = (e: A.Expr): any => {
    this.ctx.host.tick(this.ctx.depth);
    try {
      return this.expression(e);
    } catch (error) {
      if (error instanceof Returned) throw error;
      throw located(error, this.program.span(e));
    }
  };
  private expression(e: A.Expr): any {
    switch (e.$kind) {
      case 'IdentExpr':
        return this.lookup(e.ident.value);
      case 'StringLit': {
        if (e.value.startsWith("'")) return e.value.slice(1, -1);
        const text: string = JSON.parse(
          e.isFormatString ? e.value.slice(1) : e.value
        );
        return text.replace(/\{([^{}]*)\}/g, (_, key: string) => {
          if (!/^[$\w]+(?:\.\w+)*$/.test(key))
            unsupported('interpolation ' + key);
          const [root, ...keys] = key.split('.');
          return display(keys.reduce((v, k) => field(v, k), this.lookup(root)));
        });
      }
      case 'IntLit':
        return new Num(BigInt(e.value.replaceAll('_', '')));
      case 'DecLit':
        return decimal(e.value.replaceAll('_', ''));
      case 'BoolLit':
        return e.value;
      case 'NoneLit':
        return null;
      case 'TupleExpr':
        return e.exprs.map(this.eval);
      case 'GroupedExpr':
        return this.eval(e.expr);
      case 'DotExpr': {
        if (selfMember(e)) return this.load(e.memberName.value);
        if (e.memberName.isHashIdent)
          return this.construct(ident(e.obj) + '.' + e.memberName.value, []);
        return readMember(this.eval(e.obj), e.memberName.value);
      }
      case 'IndexExpr': {
        const key = this.eval(e.index);
        if (
          e.obj.$kind === 'DotExpr' &&
          selfMember(e.obj) &&
          this.slot(e.obj.memberName.value).$kind === 'StateMapDefn'
        )
          return this.load(e.obj.memberName.value, key);
        const item = this.eval(e.obj);
        if (isVariant(item)) {
          const payload = Object.values(item)[0];
          return field(
            Array.isArray(payload) ? payload : [payload],
            String(index(key))
          );
        }
        return field(list(item), String(index(key)));
      }
      case 'NotExpr':
        return !bool(this.eval(e.expr));
      case 'AndExpr':
        return bool(this.eval(e.lhs)) && bool(this.eval(e.rhs));
      case 'OrExpr':
        return bool(this.eval(e.lhs)) || bool(this.eval(e.rhs));
      case 'BinOpExpr':
        return binary(e.op, this.eval(e.lhs), this.eval(e.rhs));
      case 'InExpr': {
        const key = this.eval(e.lhs);
        if (
          e.rhs.$kind === 'DotExpr' &&
          selfMember(e.rhs) &&
          this.slot(e.rhs.memberName.value).$kind === 'StateMapDefn'
        ) {
          try {
            this.load(e.rhs.memberName.value, key);
            return !e.negative;
          } catch (err) {
            if (err instanceof Missing) return e.negative;
            throw err;
          }
        }
        return list(this.eval(e.rhs)).some((v) => equal(v, key)) !== e.negative;
      }
      case 'IsExpr': {
        const name = typeName(e.rhs),
          variant = this.program.variant(name);
        if (
          !variant &&
          [
            'WasmMsg.#Execute',
            'WasmMsg.#Migrate',
            'WasmMsg.#Instantiate',
          ].includes(name)
        )
          return (
            Object.hasOwn(this.eval(e.lhs), snake(name.split('.')[1])) !==
            e.negative
          );
        if (!variant) unsupported('type check ' + name);
        const key = snake(variant.name.value),
          value = this.eval(e.lhs);
        return (
          (value === key || (isVariant(value) && Object.hasOwn(value, key))) !==
          e.negative
        );
      }
      case 'ExistsExpr':
        try {
          return this.eval(e.expr) != null;
        } catch (err) {
          if (err instanceof Missing) return false;
          throw err;
        }
      case 'ShortTryExpr': {
        let value;
        try {
          value = this.eval(e.lhs);
        } catch (err) {
          if (!(
            err instanceof Missing ||
            (err instanceof Failure &&
              (e.lhs.$kind === 'QueryExpr' ||
                (e.lhs.$kind === 'CallExpr' && e.lhs.fallible)))
          ))
            throw err;
        }
        return value ?? this.eval(e.rhs);
      }
      case 'TryCatchElseExpr':
        try {
          return this.block(e.body);
        } catch (err) {
          if (!(err instanceof Failure)) throw err;
          const handler =
            e.catchClauses.find((c) => typeName(c.ty) === err.message)?.body ??
            e.elseBody;
          if (!handler) throw err;
          return this.block(handler);
        }
      case 'IfExpr': {
        const b = bool(this.eval(e.pred)) ? e.thenBody : e.elseBody;
        return b ? this.block(b) : null;
      }
      case 'CallExpr':
        return this.call(e);
      case 'QueryExpr':
      case 'QueryNowExpr':
        return queryCall(this.ctx, e.expr, this.eval);
      case 'FailExpr':
        return this.fail(e.value);
      case 'StructExpr':
        return this.construct(
          typeName(e.ty),
          e.fields.map((f) => ({
            name: f.name.value,
            value: f.value ? this.eval(f.value) : this.lookup(f.name.value),
          }))
        );
      default:
        return unsupported(e.$kind);
    }
  }
  private construct(name: string, args: Argument[]) {
    if (name === 'Coin')
      return this.program.named('Coin', bind(args, ['amount', 'denom']));
    const [parent, tag] = name.split('.');
    if (parent === 'Duration' || parent === 'Expiration')
      return this.program.named(parent, { [snake(tag)]: args[0]?.value ?? {} });
    const def = this.program.types.get(name);
    if (def?.$kind === 'StructDefn') {
      const fields = def.fields.toArray();
      return this.program.params(
        fields,
        bind(
          args,
          fields.map((f) => f.name.value)
        )
      );
    }
    const variant = this.program.variant(name);
    if (!variant) unsupported('constructor ' + name);
    const key = snake(variant.name.value);
    if (variant.$kind === 'EnumVariantUnitDefn' && !args.length) return key;
    if (variant.$kind === 'EnumVariantTupleDefn') {
      const values = args.map((a) => a.value);
      return this.program.named(name.split('.')[0], {
        [key]: values.length === 1 ? values[0] : values,
      });
    }
    if (variant.$kind !== 'EnumVariantStructDefn')
      unsupported('variant ' + name);
    const fields = (variant as A.EnumVariantStructDefn).fields.toArray();
    return variantValue(
      key,
      this.program.params(
        fields,
        bind(
          args,
          fields.map((f) => f.name.value)
        )
      )
    );
  }
  private helper(fn: A.FnDefn, args: Argument[]) {
    if (fn.typeParams.length) unsupported('generic function ' + fn.name.value);
    const params = fn.params.filter((p) => !p.name.isDollarIdent);
    const locals = this.program.params(
      params,
      bind(
        args,
        params.map((p) => p.name.value)
      )
    );
    const outer = this.scopes,
      label = this.label;
    this.scopes = [locals];
    this.label = fn.name.value;
    this.ctx.depth++;
    try {
      let value;
      try {
        value = this.block(fn.body);
      } catch (e) {
        if (!(e instanceof Returned)) throw e;
        value = e.value;
      }
      return this.program.cast(value, fn.returnTy);
    } finally {
      this.ctx.depth--;
      this.scopes = outer;
      this.label = label;
    }
  }
  private page(name: string, method: string, fixed: any, opts: Scope) {
    const slot = this.slot(name);
    requireValue(slot.$kind === 'StateMapDefn', 'Expected map');
    const pair = slot.indexTy.$kind === 'TupleTypeExpr';
    const compare = (x: any, y: any): number => {
      if (x instanceof Num && y instanceof Num)
        return x.raw < y.raw ? -1 : x.raw > y.raw ? 1 : 0;
      if (Array.isArray(x)) {
        // cw-storage-plus length-prefixes every component except the last.
        if (typeof x[0] === 'string') {
          const bytes = new TextEncoder();
          const diff = bytes.encode(x[0]).length - bytes.encode(y[0]).length;
          if (diff) return diff;
        }
        return compare(x[0], y[0]) || compare(x[1], y[1]);
      }
      const bytes = new TextEncoder();
      const a = bytes.encode(str(x)),
        b = bytes.encode(str(y));
      for (let j = 0; j < Math.min(a.length, b.length); j++)
        if (a[j] !== b[j]) return a[j] - b[j];
      return a.length - b.length;
    };
    const rows: [any, any][] = [];
    const direction = opts.descending ? -1 : 1;
    for (const [key, value] of Object.entries(
      this.ctx.state[slot.namespace] ?? {}
    )) {
      this.ctx.host.tick(this.ctx.depth);
      let item = this.program.cast(pair ? JSON.parse(key) : key, slot.indexTy);
      if (fixed !== undefined) {
        requireValue(pair, 'Expected pair key');
        if (!equal(item[0], fixed)) continue;
        item = item[1];
      }
      if (
        opts.start_after != null &&
        compare(item, opts.start_after) * direction <= 0
      )
        continue;
      rows.push([item, copy(value)]);
    }
    rows.sort((a, b) => direction * compare(a[0], b[0]));
    return rows
      .slice(0, opts.limit == null ? rows.length : index(opts.limit))
      .map((row) =>
        method === 'keys' ? row[0] : method === 'values' ? row[1] : row
      );
  }

  private call(e: A.CallExpr): any {
    const dot = e.fn.$kind === 'DotExpr' ? e.fn : null;
    const owner = dot ? ident(dot.obj) : '';
    const method = dot ? dot.memberName.value : ident(e.fn);
    if (dot && method === 'remove' && !e.args.length) {
      const ref = reference(dot.obj, this.eval);
      if (ref.root !== '$state') unsupported('remove target');
      this.write(this.path(ref.keys), 'remove', null);
      return null;
    }
    if (dot && method === 'at_height') {
      const ref = reference(dot.obj, this.eval);
      const path = this.path(ref.keys);
      requireValue(
        ref.root === '$state' && path.slot.snapshot,
        'Expected snapshot storage'
      );
      const [name, key] = path.keys;
      const current =
        key === undefined ? this.ctx.state[name] : this.ctx.state[name]?.[key];
      return this.ctx.host.historical(
        JSON.stringify([this.ctx.address, name, key ?? null]),
        integer(this.eval(e.args.at(0)!.value), 'U64').raw,
        current ?? null
      );
    }
    if (dot && ['range', 'keys', 'values', 'prefix'].includes(method)) {
      const prefix =
        dot.obj.$kind === 'CallExpr' &&
        dot.obj.fn.$kind === 'DotExpr' &&
        dot.obj.fn.memberName.value === 'prefix'
          ? dot.obj
          : null;
      const root =
        prefix && prefix.fn.$kind === 'DotExpr' ? prefix.fn.obj : dot.obj;
      if (root.$kind === 'DotExpr' && selfMember(root)) {
        const args = this.args(e);
        const fixed = prefix
          ? this.args(prefix)[0]?.value
          : method === 'prefix'
            ? args.shift()?.value
            : undefined;
        return this.page(
          root.memberName.value,
          method,
          fixed,
          bind(args, ['start_after', 'limit', 'descending'])
        );
      }
    }
    if (owner === 'CW2') {
      if (method === 'get_contract_version') {
        if (!Object.hasOwn(this.ctx.state, 'contract_info'))
          throw new Missing();
        return copy(this.ctx.state.contract_info);
      }
      if (method === 'set_contract_version') {
        this.writable();
        const [contract, version] = e.args
          .toArray()
          .slice(-2)
          .map((x) => str(this.eval(x.value)));
        this.ctx.state.contract_info = { contract, version };
        return null;
      }
    }
    const args = this.args(e);
    const [a, b] = args.map((arg) => arg.value);
    if (dot && ['push', 'insert', 'remove_at'].includes(method)) {
      const ref = reference(dot.obj, this.eval);
      const stored = ref.root === '$state';
      const items = stored
        ? [...list(this.load(ref.keys[0]))]
        : list(this.eval(dot.obj));
      if (method === 'push') items.push(copy(a));
      else {
        const index = Number(num(a).raw);
        requireValue(
          index >= 0 &&
            (method === 'insert'
              ? index <= items.length
              : index < items.length),
          'List index out of bounds'
        );
        if (method === 'insert') items.splice(index, 0, copy(b));
        else items.splice(index, 1);
      }
      if (stored) this.write(this.path(ref.keys), '=', items);
      return null;
    }
    if (owner === 'Proto') return protobuf(method, a, b);
    if (owner === 'Hex' && method === 'encode')
      return Array.from(bytes(str(a)), (byte) =>
        byte.toString(16).padStart(2, '0')
      ).join('');
    if (owner === 'Hex' && method === 'decode') {
      requireValue(/^(?:[0-9a-fA-F]{2})*$/.test(str(a)), 'Invalid hex');
      return encodeBytes(
        Uint8Array.from(a.match(/../g) ?? [], (pair: string) =>
          parseInt(pair, 16)
        )
      );
    }
    if (owner === 'Bank' && method === 'valid_denom')
      return /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/.test(str(a));
    if (!dot && method === 'must_pay') {
      const funds = list(field(a, 'funds'));
      requireValue(
        funds.length === 1 &&
          funds[0].denom === b &&
          num(funds[0].amount).raw > 0n,
        'Invalid payment'
      );
      return funds[0].amount;
    }
    if (!dot && method === 'nonpayable') {
      requireValue(!list(field(a, 'funds')).length, 'Unexpected funds');
      return null;
    }
    if (
      owner === 'Timestamp' &&
      ['from_nanos', 'from_seconds'].includes(method)
    )
      return new Num(
        num(a).raw * (method === 'from_seconds' ? 1000000000n : 1n),
        'Timestamp'
      );
    const fn = this.program.defs.get(method);
    if ((!dot || owner === '$') && fn?.$kind === 'FnDefn')
      return this.helper(fn, args);
    if (!dot) {
      if (args.length === 1) {
        if (integral.test(method)) return integer(a, method);
        if (method === 'Uint64') return integer(a, 'Uint64');
        if (method === 'sha256') return encodeBytes(sha256(bytes(str(a))));
        if (method === 'SignedDecimal256')
          return decimal(display(a), 'SignedDecimal256');
        if (method === 'Some') return a;
        if (method === 'String') return display(a);
        if (method === 'Addr') return str(a);
        if (method === 'Dec') return decimal(display(a));
        if (method === 'serialize') return encodeJSON(a);
        if (method === 'deserialize' && e.typeArgs.length === 1)
          return this.program.cast(decodeJSON(str(a)), e.typeArgs.at(0)!, true);
      }
      return this.construct(method, args);
    }
    if (method.startsWith('#'))
      return this.construct(owner + '.' + method, args);
    if (owner === 'Addr' && args.length === 1) {
      if (method === 'unchecked') return str(a);
      if (method === 'validate') {
        const length = new TextEncoder().encode(str(a)).length;
        requireValue(
          length >= 3 && length <= 90 && a.toLowerCase() === a,
          'StdError'
        );
        return a;
      }
    }
    if (owner === 'Dec') {
      if (method === 'one' && !args.length) return decimal('1');
      if (method === 'zero' && !args.length) return decimal('0');
      if (method === 'percent' && args.length === 1)
        return new Num((num(a).raw * scale) / 100n, 'Dec');
      if (method === 'permille' && args.length === 1)
        return new Num((num(a).raw * scale) / 1000n, 'Dec');
      if (method === 'ratio' && args.length === 2)
        return new Num(divide(num(a).raw * scale, num(b).raw), 'Dec');
    }
    if (
      method === 'parse_response' &&
      dot.obj.$kind === 'DotExpr' &&
      ident(dot.obj.obj) === 'Wasm' &&
      dot.obj.memberName.value === '#instantiate'
    ) {
      if (!this.ctx.reply?.instance || a !== this.ctx.reply.data)
        throw new Failure('Invalid instantiate response');
      return this.ctx.reply.instance;
    }
    if (
      method === 'parse_response' &&
      dot.obj.nearestNodeCtx.text === 'Wasm.#execute'
    ) {
      requireValue(
        this.ctx.reply && this.ctx.reply.data === a && a,
        'Missing execute response'
      );
      const data = bytes(a);
      requireValue(data[0] === 10, 'Invalid response tag');
      let pos = 1,
        length = 0,
        shift = 0;
      while (true) {
        requireValue(pos < data.length && shift < 35, 'Invalid length');
        const n = data[pos++];
        length += (n & 127) * 2 ** shift;
        if (n < 128) break;
        shift += 7;
      }
      requireValue(pos + length === data.length, 'Invalid execute response');
      return { data: length ? encodeBytes(data.subarray(pos)) : null };
    }
    const obj = this.eval(dot.obj);
    if (method === 'shorter') {
      const unit = Object.hasOwn(obj, 'height') ? 'height' : 'time';
      requireValue(Object.hasOwn(a, unit), 'Duration units differ');
      return binary('<', obj[unit], a[unit]);
    }
    if (method === 'extend') {
      if (Object.hasOwn(obj, 'never')) return obj;
      if (Object.hasOwn(obj, 'at_height') && Object.hasOwn(a, 'height'))
        return variantValue('at_height', binary('+', obj.at_height, a.height));
      requireValue(
        Object.hasOwn(obj, 'at_time') && Object.hasOwn(a, 'time'),
        'Expiration units differ'
      );
      return variantValue(
        'at_time',
        new Num(
          num(obj.at_time).raw + num(a.time).raw * 1000000000n,
          'Timestamp'
        )
      );
    }
    if (method === 'after') {
      if (Object.hasOwn(obj, 'height'))
        return variantValue('at_height', binary('+', a.height, obj.height));
      return variantValue(
        'at_time',
        new Num(num(a.time).raw + num(obj.time).raw * 1000000000n, 'Timestamp')
      );
    }
    if (method === 'is_expired') {
      if (Object.hasOwn(obj, 'never')) return false;
      return Object.hasOwn(obj, 'at_height')
        ? binary('>=', a.height, obj.at_height)
        : binary('>=', a.time, obj.at_time);
    }
    if (method === 'plus_seconds' || method === 'plus_nanos')
      return new Num(
        num(obj).raw +
          num(a).raw * (method === 'plus_seconds' ? 1000000000n : 1n),
        'Timestamp'
      );
    if (!args.length) {
      if (method === 'to_string') return display(obj);
      if (method === 'to_base64') {
        bytes(str(obj));
        return obj;
      }
      if (method === 'len' || method === 'is_empty') {
        const n =
          typeof obj === 'string'
            ? new TextEncoder().encode(obj).length
            : list(obj).length;
        return method === 'len' ? new Num(BigInt(n)) : n === 0;
      }
      if (method === 'enumerate')
        return list(obj).map((v, i) => [new Num(BigInt(i)), v]);
      if (method === 'seconds')
        return new Num(num(obj).raw / 1_000_000_000n, 'U64');
      if (method === 'nanos' || method === 'atomics')
        return new Num(num(obj).raw, method === 'nanos' ? 'U64' : 'U128');
      if (method === 'isqrt') {
        const n = num(obj).raw;
        requireValue(n >= 0n, 'Negative square root');
        let r = n,
          next = (n + 1n) / 2n;
        while (next < r) {
          r = next;
          next = (r + n / r) / 2n;
        }
        return new Num(r, obj.type);
      }
    }
    if (args.length === 1) {
      if (
        method === 'add' ||
        method === 'sub' ||
        method === 'mul' ||
        method === 'div'
      )
        return binary(
          { add: '+', sub: '-', mul: '*', div: '/' }[method],
          obj,
          a
        );
      if (
        ['checked_add', 'checked_sub', 'checked_mul', 'checked_div'].includes(
          method
        )
      )
        return binary(
          '+-*/'[
            [
              'checked_add',
              'checked_sub',
              'checked_mul',
              'checked_div',
            ].indexOf(method)
          ],
          obj,
          a
        );
      if (method === 'full_mul')
        return new Num(num(obj).raw * num(a).raw, 'U256');
      if (method === 'saturating_sub')
        return new Num(
          num(obj).raw > num(a).raw ? num(obj).raw - num(a).raw : 0n,
          obj.type
        );
      if (method === 'min' || method === 'max')
        return binary(method === 'min' ? '<' : '>', obj, a) ? obj : a;
    }
    if (method === 'multiply_ratio' && args.length === 2)
      return new Num(divide(num(obj).raw * num(a).raw, num(b).raw), obj.type);
    return unsupported('method ' + method);
  }
}

export function run(ctx: Context, kind: string, msg: any) {
  const frame = new Frame(ctx);
  let entry: Entry | A.InlineReply | undefined;
  try {
    let params = dictionary();
    if (ctx.reply) {
      const route = Math.floor(ctx.reply.id / 2 ** 32);
      entry = ctx.program.replies[(route || ctx.reply.id) - 1];
      requireValue(entry, 'Unknown reply id ' + ctx.reply.id);
      const outcome = ctx.reply.error === undefined ? 'success' : 'error';
      // Rust dispatches by msg.id. With reply_always a single callback can
      // handle both results, but only the actual outcome provides its fields.
      if (entry.$kind === 'InlineReply') {
        const values = [
          frame.env(),
          ...(outcome === 'success'
            ? [ctx.reply.events, ctx.reply.data]
            : [ctx.reply.error]),
        ];
        entry.params.forEach((p, i) => (params[p.name.value] = values[i]));
      } else if (entry.params.length || route) {
        requireValue(
          route && entry.params.length === 1 && entry.kind.value === outcome,
          'Unknown reply route'
        );
        params[entry.params.at(0)!.name.value] = integer(
          ctx.reply.id % 2 ** 32,
          'U64'
        );
      }
    } else {
      const dispatch = kind === 'exec' || kind === 'query';
      requireValue(
        record(msg) && (!dispatch || Object.keys(msg).length === 1),
        'Invalid ' + kind + ' message'
      );
      const name = dispatch ? Object.keys(msg)[0] : kind;
      entry = ctx.program.handlers.get(kind + ' ' + name);
      if (!entry && kind === 'instantiate' && !Object.keys(msg).length)
        return { value: null, frame };
      requireValue(entry, 'Unknown ' + kind + ' ' + name);
      let payload = dispatch ? msg[name] : msg;
      if (
        (entry.$kind === 'MigrateDefn' && entry.transparent) ||
        ((entry.$kind === 'ExecDefn' || entry.$kind === 'QueryDefn') &&
          entry.isTuple)
      ) {
        const values = entry.params.length === 1 ? [payload] : list(payload);
        requireValue(
          values.length === entry.params.length,
          'Invalid tuple message length'
        );
        payload = Object.fromEntries(
          entry.params.map((p, j) => [p.name.value, values[j]])
        );
      }
      params = ctx.program.params(entry.params.toArray(), payload, true);
    }
    return { value: frame.invoke(entry, params), frame };
  } catch (e) {
    throw located(e, ctx.program.span(entry ?? ctx.program.contract));
  }
}
