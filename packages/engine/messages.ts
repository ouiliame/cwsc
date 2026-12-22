import type * as A from '../compiler/src/ast';
import type {
  Bindings,
  Block,
  Coin,
  Event,
  Message,
  Span,
  TraceStep,
} from './api';
import { Program, ident, typeName } from './program';
import {
  bytes,
  decodeJSON,
  dictionary,
  encodeBytes,
  Failure,
  field,
  index,
  integer,
  json,
  record,
  requireValue,
  snake,
  str,
  unsupported,
} from './value';

export interface Host {
  bindings: Bindings;
  block: Block;
  checkpoint(key: string, previous: any): void;
  historical(key: string, height: bigint, current: any): any;
  trace: TraceStep[];
  tick(depth: number): void;
  balance(address: string, denom: string): string;
  allBalances(address: string): Coin[];
  supply(denom: string): string;
  program(address: string): Program;
  query(address: string, msg: any, depth: number): any;
}

export type Outgoing = { message: Message; span: Span };
export type Callback = {
  id: number;
  error?: string;
  events: Event[];
  data: string | null;
  instance?: { contract_address: string; data: string | null };
};
export type Context = {
  host: Host;
  program: Program;
  address: string;
  state: Record<string, any>;
  depth: number;
  sender?: string;
  funds?: Coin[];
  readOnly: boolean;
  reply?: Callback;
};
export type Argument = { name?: string; value: any };
export function bind(args: Argument[], names: string[]) {
  const result = dictionary();
  for (const [i, a] of args.entries()) {
    const name = a.name ?? names[i];
    requireValue(
      name && names.includes(name) && !Object.hasOwn(result, name),
      'Invalid argument ' + (name ?? i)
    );
    result[name] = a.value;
  }
  return result;
}

export function makeEvent(type: string, attrs: Record<string, string>): Event {
  return {
    type,
    attributes: Object.entries(attrs).map(([key, value]) => ({ key, value })),
  };
}

export function coins(input: any): Coin[] {
  requireValue(Array.isArray(input), 'Expected coins');
  return input.map((c) => {
    const amount = integer(field(c, 'amount'), 'U128').toString();
    const denom = str(field(c, 'denom'));
    requireValue(denom.length, 'Empty denomination');
    return { denom, amount };
  });
}

// The reply carries a protobuf MsgInstantiateContractResponse or
// MsgExecuteContractResponse. Both use length-delimited fields.
export function replyData(kind: string, address: string, data: string | null) {
  if (kind !== 'instantiate' && data == null) return null;
  const result: number[] = [];
  function add(id: number, buf: Uint8Array) {
    if (!buf.length) return;
    result.push(id * 8 + 2);
    let length = buf.length;
    while (length >= 128) {
      result.push((length % 128) + 128);
      length = Math.floor(length / 128);
    }
    result.push(length);
    for (const b of buf) result.push(b);
  }
  if (kind === 'instantiate') add(1, new TextEncoder().encode(address));
  if (data) add(kind === 'instantiate' ? 2 : 1, bytes(data));
  return encodeBytes(Uint8Array.from(result));
}

type Evaluate = (expr: A.Expr) => any;

function argumentsOf(e: A.CallExpr, evalExpr: Evaluate) {
  return e.args.map((a) => ({ name: a.name?.value, value: evalExpr(a.value) }));
}

function contractTarget(expr: A.Expr, ctx: Context, evalExpr: Evaluate) {
  if (ident(expr) === '$') return ctx.address;
  if (expr.$kind === 'CallExpr' && ident(expr.fn) && expr.args.length === 1)
    return str(evalExpr(expr.args.at(0)!.value));
  return unsupported('contract target ' + expr.nearestNodeCtx.text);
}

function payload(
  ctx: Context,
  target: string,
  method: string,
  kind: 'query' | 'exec',
  args: Argument[]
) {
  // A typed call can use positional arguments. Resolve these against the
  // destination signature; named messages can be routed even if it is absent.
  try {
    const p = ctx.host.program(target);
    const entry = p.handlers.get(kind + ' ' + method);
    requireValue(entry, 'Unknown ' + kind + ' ' + method);
    const params = entry.params.toArray();
    const values = bind(
      args,
      params.map((p) => p.name.value)
    );
    const typed = p.params(params, values);
    if (
      (entry.$kind === 'ExecDefn' || entry.$kind === 'QueryDefn') &&
      entry.isTuple
    )
      return {
        [method]: json(
          params.length === 1
            ? typed[params[0].name.value]
            : params.map((p) => typed[p.name.value])
        ),
      };
    // Preserve omitted optional fields in the visible message.
    return {
      [method]: json(
        Object.fromEntries(Object.keys(values).map((k) => [k, typed[k]]))
      ),
    };
  } catch (e) {
    if (!(e instanceof Failure) || !args.every((a) => a.name)) throw e;
    return {
      [method]: json(
        bind(
          args,
          args.map((a) => a.name!)
        )
      ),
    };
  }
}

export function queryCall(ctx: Context, e: A.Expr, evalExpr: Evaluate) {
  if (e.$kind !== 'CallExpr' || e.fn.$kind !== 'DotExpr')
    return unsupported('query expression');
  const obj = e.fn.obj,
    method = snake(e.fn.memberName.value);
  const args = argumentsOf(e, evalExpr);
  let value: any;
  if (ident(obj) === 'Chain' && method === 'query') {
    const query = ctx.host.bindings.customQuery;
    requireValue(query, 'No custom query binding');
    const request = ctx.program.cast(args[0].value, e.typeArgs.at(0)!);
    return ctx.program.cast(query(json(request)), e.typeArgs.at(1)!, true);
  }
  if (ident(obj) === 'Bank' && method === 'balance') {
    const p = bind(args, ['address', 'denom']);
    value = {
      denom: str(p.denom),
      amount: integer(ctx.host.balance(str(p.address), p.denom), 'U128'),
    };
  } else if (ident(obj) === 'Bank' && method === 'all_balances') {
    const address = str(bind(args, ['address']).address);
    value = ctx.host
      .allBalances(address)
      .map((c) => ctx.program.named('Coin', c, true));
  } else if (ident(obj) === 'Bank' && method === 'supply') {
    const denom = str(bind(args, ['denom']).denom);
    value = { denom, amount: integer(ctx.host.supply(denom), 'U128') };
  } else if (ident(obj) === 'Wasm' && method === 'smart') {
    const p = bind(args, ['contract_addr', 'msg']);
    value = ctx.host.query(str(p.contract_addr), json(p.msg), ctx.depth + 1);
  } else {
    const target = contractTarget(obj, ctx, evalExpr);
    value = ctx.host.query(
      target,
      payload(ctx, target, method, 'query', args),
      ctx.depth + 1
    );
    if (
      obj.$kind === 'CallExpr' &&
      ident(obj.fn) === 'Cw20' &&
      method === 'balance' &&
      record(value)
    ) {
      value = field(value, 'balance');
    }
  }
  if (e.typeArgs.length > 1) unsupported('query type parameters');
  return e.typeArgs.length
    ? ctx.program.cast(json(value), e.typeArgs.at(0)!, true)
    : value;
}

function wasmPayload(encoded: string) {
  // The sender can enqueue arbitrary Binary. Invalid JSON is a failure in
  // the receiving frame, where reply_on_error can catch it. All entry
  // points require an object, so null always fails at that boundary.
  try {
    return decodeJSON(str(encoded));
  } catch (e) {
    if (e instanceof Failure) return null;
    throw e;
  }
}

function moduleMessage(
  module: string,
  method: string,
  args: Argument[],
  base: Message
): Message {
  if (module === 'Stargate' && method === 'send') {
    const p = bind(args, ['type_url', 'value']);
    bytes(str(p.value));
    return { ...base, kind: 'stargate', target: str(p.type_url), msg: p.value };
  }
  if (module === 'Bank') {
    if (method === 'send') {
      const p = bind(args, ['to_address', 'amount']);
      return {
        ...base,
        kind: 'send',
        target: str(p.to_address),
        funds: coins(p.amount),
      };
    }
    if (method === 'burn')
      return {
        ...base,
        kind: 'burn',
        funds: coins(bind(args, ['amount']).amount),
      };
  }
  if (module === 'Wasm') {
    if (method === 'instantiate' || method === 'instantiate2') {
      const p = bind(args, [
        'admin',
        'code_id',
        'msg',
        'funds',
        'label',
        'salt',
      ]);
      return {
        ...base,
        kind: 'instantiate',
        ...(method === 'instantiate2' ? { salt: str(p.salt) } : {}),
        codeId: index(p.code_id),
        label: str(p.label),
        admin: p.admin == null ? null : str(p.admin),
        msg: wasmPayload(p.msg ?? ''),
        funds: coins(p.funds ?? []),
      };
    }
    if (method === 'execute' || method === 'migrate') {
      const upgrade = method === 'migrate';
      const p = bind(
        args,
        upgrade
          ? ['contract_addr', 'new_code_id', 'msg']
          : ['contract_addr', 'msg', 'funds']
      );
      return {
        ...base,
        kind: method,
        target: str(p.contract_addr),
        msg: wasmPayload(p.msg),
        funds: coins(p.funds ?? []),
        ...(upgrade ? { codeId: index(p.new_code_id) } : {}),
      };
    }
  }
  return unsupported(module + '.#' + method);
}

export function outgoing(
  ctx: Context,
  stmt: A.Stmt,
  evalExpr: Evaluate
): Message {
  const base: Message = {
    kind: 'execute',
    target: '',
    funds: [],
    msg: {},
    replyOn: 'never',
    id: 0,
  };
  let s = stmt;
  if (s.$kind === 'AnnotStmt') {
    if (s.annotations.length !== 1) unsupported('multiple annotations');
    const a = s.annotations.at(0)!.value;
    if (
      a.$kind !== 'CallExpr' ||
      a.fn.$kind !== 'DotExpr' ||
      ident(a.fn.obj) !== 'reply' ||
      ![1, 2].includes(a.args.length)
    )
      unsupported('annotation');
    const mode = a.fn.memberName.value;
    if (mode !== 'success' && mode !== 'error' && mode !== 'always')
      unsupported('reply mode ' + mode);
    const name = ident(a.args.at(0)!.value);
    const id =
      ctx.program.replies.findIndex(
        (d) =>
          d.$kind === 'ReplyDefn' &&
          d.name.value === name &&
          (mode === 'always' || d.kind.value === mode)
      ) + 1;
    if (!id) unsupported('reply handler ' + name);
    base.id =
      a.args.length === 2
        ? id * 2 ** 32 + index(integer(evalExpr(a.args.at(1)!.value), 'U32'))
        : id;
    base.replyOn = mode;
    s = s.inner;
  }
  if (s.$kind === 'SendStmt') {
    if (s.reply) {
      const mode = s.reply.kind.value;
      if (mode !== 'success' && mode !== 'error' && mode !== 'always')
        unsupported('inline reply mode');
      if (base.id) unsupported('conflicting reply modes');
      base.replyOn = mode;
      base.id = ctx.program.replies.indexOf(s.reply) + 1;
    }
    if (s.value.$kind !== 'StructExpr') unsupported('send expression');
    const [module, method] = typeName(s.value.ty).split('.');
    if (!method) unsupported('send module');
    const args = s.value.fields.map((f) => {
      if (!f.value) unsupported('implicit send field');
      return { name: f.name.value, value: evalExpr(f.value) };
    });
    return moduleMessage(module, snake(method), args, base);
  }
  if (s.$kind !== 'ExecStmt' && s.$kind !== 'DelegateExecStmt')
    unsupported(s.$kind);
  let e = s.value;
  if (
    e.$kind === 'CallExpr' &&
    e.fn.$kind === 'DotExpr' &&
    e.fn.memberName.value.startsWith('reply_')
  ) {
    if (base.id) unsupported('conflicting reply modes');
    const mode = e.fn.memberName.value.replace(/^reply_(on_)?/, '');
    if (
      mode !== 'success' &&
      mode !== 'error' &&
      mode !== 'always' &&
      mode !== 'never'
    )
      unsupported('reply mode ' + mode);
    base.replyOn = mode;
    const attrs = bind(argumentsOf(e, evalExpr), ['id', 'gas_limit']);
    if (attrs.gas_limit != null) unsupported('gas limits');
    base.id = attrs.id == null ? 0 : index(attrs.id);
    e = e.fn.obj;
  }
  if (
    e.$kind !== 'CallExpr' ||
    (e.fn.$kind === 'IdentExpr' && ident(e.fn) === 'deserialize')
  ) {
    const value = evalExpr(e);
    const kind = Object.keys(value)[0];
    const bank = kind === 'bank';
    const inner = bank || kind === 'wasm' ? value[kind] : value;
    const tag = Object.keys(inner)[0];
    const fields = Object.entries(inner[tag]).map(([name, value]) => ({
      name,
      value,
    }));
    return moduleMessage(bank ? 'Bank' : 'Wasm', tag, fields, base);
  }
  const args = argumentsOf(e, evalExpr);
  if (s.$kind === 'DelegateExecStmt') {
    const method = snake(ident(e.fn));
    return {
      ...base,
      target: ctx.address,
      msg: payload(ctx, ctx.address, method, 'exec', args),
    };
  }
  if (e.fn.$kind !== 'DotExpr') unsupported('outgoing message');
  const method = snake(e.fn.memberName.value);
  const obj = e.fn.obj;
  if (ident(obj) === 'Chain' && method === 'send')
    return {
      ...base,
      kind: 'custom',
      msg: json(ctx.program.cast(args[0].value, e.typeArgs.at(0)!)),
    };
  if (ident(obj) && ident(obj) !== '$')
    return moduleMessage(ident(obj), method, args, base);
  const target = contractTarget(obj, ctx, evalExpr);
  return { ...base, target, msg: payload(ctx, target, method, 'exec', args) };
}
