import type * as A from '../compiler/src/ast';
import { CWScriptParser } from '../compiler/src/parser/CWScriptParser';
import { compose } from '../compiler/src/semantics/composition';
import { StaticAnalysisVisitor } from '../compiler/src/semantics/static-analysis-visitor';
import { EngineError, type Description, type Handler, type Span } from './api';
import {
  bool,
  bytes,
  copy,
  decimal,
  dictionary,
  field,
  integral,
  integer,
  Num,
  record,
  requireValue,
  snake,
  str,
  unsupported,
  variantValue,
} from './value';

export type Entry =
  | A.ExecDefn
  | A.InstantiateDefn
  | A.QueryDefn
  | A.MigrateDefn
  | A.ReplyDefn;
export type Slot = A.StateItemDefn | A.StateMapDefn;
type Definition = A.StructDefn | A.EnumDefn | A.TypeAliasDefn;

export function typeName(t: A.TypeExpr | null): string {
  if (!t) return '';
  switch (t.$kind) {
    case 'IdentTypeExpr':
      return t.ident.value;
    case 'MemberTypeExpr':
      return typeName(t.ty) + '.' + t.memberName.value;
    case 'StructDefnTypeExpr':
      return t.structDefn.name?.value ?? t.nearestNodeCtx.text;
    case 'OptionTypeExpr':
      return typeName(t.ty) + '?';
    case 'GroupedTypeExpr':
      return typeName(t.ty);
    default:
      return t.nearestNodeCtx.text;
  }
}

export function ident(e: A.Expr) {
  return e.$kind === 'IdentExpr' ? e.ident.value : '';
}

function entryKind(d: Entry): Handler['kind'] {
  switch (d.$kind) {
    case 'ExecDefn':
      return 'exec';
    case 'QueryDefn':
      return 'query';
    case 'InstantiateDefn':
      return 'instantiate';
    case 'MigrateDefn':
      return 'migrate';
    case 'ReplyDefn':
      return 'reply';
  }
}
export function entryName(d: Entry) {
  return 'name' in d ? d.name.value.replace(/^#/, '') : entryKind(d);
}

export class Program {
  readonly description: Description;
  readonly contract: A.ContractDefn;
  readonly slots = new Map<string, Slot>();
  readonly types = new Map<string, Definition>();
  readonly defs = new Map<
    string,
    A.ErrorDefn | A.EventDefn | A.ConstIdentStmt | A.FnDefn
  >();
  readonly handlers = new Map<string, Entry>();
  readonly replies: (A.ReplyDefn | A.InlineReply)[] = [];
  private readonly offsets = [0];
  private readonly lines = [0];

  constructor(readonly source: string) {
    // CharStreams counts Unicode code points. Editors use UTF-16 offsets.
    for (const ch of source) {
      const end = this.offsets.at(-1)! + ch.length;
      this.offsets.push(end);
      if (ch === '\n') this.lines.push(end);
    }
    const parsed = CWScriptParser.parse(source);
    const analysis = new StaticAnalysisVisitor(source);
    const issue = [...parsed.diagnostics, ...analysis.visit(parsed.ast)].find(
      (d) => d.severity === 1
    );
    if (issue) {
      const { line, character } = issue.range.start;
      const start = (this.lines[line] ?? 0) + character;
      throw new EngineError(
        typeof issue.message === 'string' ? issue.message : issue.message.value,
        this.range(start, Math.min(start + 1, source.length))
      );
    }
    for (const s of parsed.ast.stmts.toArray()) {
      if (s.$kind === 'ImportStmt')
        throw new EngineError(
          'Unsupported import. Include the definitions in this source.',
          this.span(s)
        );
    }
    const { contract } = compose(parsed, new Map(), (msg, n) => {
      throw new EngineError(msg, this.span(n));
    });
    if (!contract) throw new EngineError('Expected a contract definition');
    this.contract = contract;
    this.description = { name: contract.name.value, state: [], handlers: [] };
    for (const s of [
      ...parsed.ast.stmts.toArray(),
      ...contract.body.stmts.toArray(),
    ]) {
      if (s.$kind === 'ContractDefn' || s.$kind === 'InterfaceDefn') continue;
      for (const t of s.walkDescendants()) {
        if (t.$kind === 'StructDefn') {
          const d = t as A.StructDefn;
          if (d.name) this.types.set(d.name.value, d);
        }
      }
      switch (s.$kind) {
        case 'StateBlockDefn':
          s.stateFields.forEach((f) => {
            const name = f.name.value;
            this.slots.set(name, f);
            this.description.state.push({
              name,
              type: typeName(f.ty),
              ...('indexTy' in f ? { keyType: typeName(f.indexTy) } : {}),
            });
          });
          break;
        case 'EnumDefn':
        case 'StructDefn':
        case 'TypeAliasDefn':
          if (s.name) this.types.set(s.name.value, s);
          break;
        case 'ConstIdentStmt':
        case 'ErrorDefn':
        case 'EventDefn':
        case 'FnDefn':
          this.defs.set(s.name.value, s);
          break;
        case 'ReplyDefn':
        case 'InstantiateDefn':
        case 'ExecDefn':
        case 'QueryDefn':
        case 'MigrateDefn': {
          const kind = entryKind(s),
            name = entryName(s);
          if (s.$kind === 'ReplyDefn') this.replies.push(s);
          else this.handlers.set(kind + ' ' + name, s);
          this.description.handlers.push({
            kind,
            name,
            span: this.span(s),
            params: s.params.map((p) => ({
              name: p.name.value,
              type: typeName(p.ty),
              optional: p.optional || p.ty?.$kind === 'OptionTypeExpr',
            })),
          });
          break;
        }
        default:
          throw new EngineError(
            'Unsupported declaration ' + s.$kind,
            this.span(s)
          );
      }
    }
    for (const node of contract.body.walkDescendants())
      if (node.$kind === 'InlineReply')
        this.replies.push(node as A.InlineReply);
  }

  private range(start: number, end: number): Span {
    const position = (offset: number) => {
      let lo = 0,
        hi = this.lines.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (this.lines[mid] <= offset) lo = mid;
        else hi = mid;
      }
      return { line: lo + 1, column: offset - this.lines[lo] + 1 };
    };
    const last = position(end);
    return {
      start,
      end,
      ...position(start),
      endLine: last.line,
      endColumn: last.column,
    };
  }
  span(node: A.AstNode): Span {
    const ctx = node.nearestNodeCtx;
    const start = this.offsets[ctx.start.startIndex] ?? 0;
    return this.range(
      start,
      this.offsets[(ctx.stop ?? ctx.start).stopIndex + 1] ?? this.source.length
    );
  }
  params(params: A.Param[], input: any, wire = false) {
    requireValue(record(input), 'Expected a message object');
    const result = dictionary();
    for (const p of params) {
      const name = p.name.value;
      const v = Object.hasOwn(input, name) ? input[name] : undefined;
      try {
        if (v == null && (p.optional || p.ty?.$kind === 'OptionTypeExpr'))
          result[name] = null;
        else {
          requireValue(v !== undefined, 'Missing field ' + name);
          result[name] = this.cast(v, p.ty, wire);
        }
      } catch (e) {
        if (e instanceof EngineError && !e.span.end) e.span = this.span(p);
        throw e;
      }
    }
    for (const key of Object.keys(input))
      requireValue(Object.hasOwn(result, key), 'Unknown field ' + key);
    return result;
  }
  cast(x: any, t: A.TypeExpr | null, wire = false): any {
    if (!t) return copy(x);
    switch (t.$kind) {
      case 'OptionTypeExpr':
        return x == null ? null : this.cast(x, t.ty, wire);
      case 'GroupedTypeExpr':
        return this.cast(x, t.ty, wire);
      case 'TupleTypeExpr':
        requireValue(
          Array.isArray(x) && x.length === t.elements.length,
          'Invalid tuple'
        );
        return t.elements.map((ty, i) => this.cast(x[i], ty, wire));
      case 'ArrayTypeExpr':
        requireValue(
          Array.isArray(x) && x.length === Number(t.size.value),
          'Invalid array length'
        );
        return x.map((v) => this.cast(v, t.ty, wire));
      case 'ParamzdTypeExpr': {
        const element = !t.typeArgs.length
          ? t.ty
          : typeName(t.ty) === 'List' && t.typeArgs.length === 1
          ? t.typeArgs.at(0)
          : null;
        if (!element) unsupported('generic ' + typeName(t));
        requireValue(Array.isArray(x), 'Expected list');
        return x.map((v) => this.cast(v, element, wire));
      }
      case 'StructDefnTypeExpr':
        return this.params(t.structDefn.fields.toArray(), x, wire);
      case 'IdentTypeExpr':
        return this.named(t.ident.value, x, wire);
      default:
        return unsupported('type ' + typeName(t));
    }
  }
  named(name: string, x: any, wire = false): any {
    if (integral.test(name)) {
      if (wire) {
        if (name === 'U128' || name === 'U256')
          requireValue(
            typeof x === 'string',
            'Expected ' + name + ' as a decimal string'
          );
        else if (typeof x === 'string')
          requireValue(
            (name === 'U64' || name === 'Int') &&
              !Number.isSafeInteger(Number(x)),
            'Expected ' + name + ' as a JSON number'
          );
      }
      return integer(x, name);
    }
    switch (name) {
      case 'String':
      case 'Address':
      case 'Addr':
        return str(x);
      case 'Binary':
        bytes(str(x));
        return x;
      case 'Bool':
        return bool(x);
      case 'Dec':
        return decimal(x);
      case 'Coin':
        return {
          denom: str(field(x, 'denom')),
          amount: this.named('U128', field(x, 'amount'), wire),
        };
    }
    const def = this.types.get(name);
    if (!def) unsupported('type ' + name);
    if (def.$kind === 'TypeAliasDefn') return this.cast(x, def.ty, wire);
    if (def.$kind === 'StructDefn')
      return this.params(def.fields.toArray(), x, wire);
    const key =
      typeof x === 'string'
        ? x
        : record(x) && Object.keys(x).length === 1
        ? Object.keys(x)[0]
        : undefined;
    const variant = def.variants.find((v) => snake(v.name.value) === key);
    requireValue(key && variant, 'Invalid ' + name + ' variant');
    if (variant.$kind === 'EnumVariantUnitDefn') {
      requireValue(x === key, 'Expected unit ' + key);
      return key;
    }
    if (!('fields' in variant)) unsupported('tuple variant ' + key);
    return variantValue(
      key,
      this.params(
        (variant as A.EnumVariantStructDefn).fields.toArray(),
        field(x, key),
        wire
      )
    );
  }
  variant(name: string) {
    const [parent, child] = name.split('.');
    const def = this.types.get(parent);
    if (def?.$kind !== 'EnumDefn') return undefined;
    return def.variants.find((v) => v.name.value === child);
  }
  mapKey(slot: Slot, x: any) {
    requireValue(slot.$kind === 'StateMapDefn', 'Expected a map');
    const key = this.cast(x, slot.indexTy);
    if (Array.isArray(key)) return JSON.stringify(key);
    if (typeof key === 'string' || key instanceof Num) return String(key);
    return unsupported('map key');
  }
}
export function parse(source: string) {
  try {
    return new Program(source);
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw new EngineError(e instanceof Error ? e.message : String(e));
  }
}
export function inspect(source: string): Description {
  return parse(source).description;
}
