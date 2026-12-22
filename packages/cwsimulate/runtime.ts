import {
  EngineError,
  type Account,
  type Block,
  type Change,
  type Code,
  type Coin,
  type Contract,
  type Event,
  type Message,
  type Result,
  type TraceStep,
} from '../engine/api.ts';
import { bytes, encodeBytes, integer, str } from '../engine/value.ts';
import { codeFor } from './registry.ts';
import { binary, decode, emptyStorage, invoke, state, type Storage } from './vm.ts';

type Instance = Contract & { dict: Storage };
type Bank = Map<string, Map<string, bigint>>;
export type World = { block: Block; bank: Bank; codes: Code[]; contracts: Map<string, Instance> };

export function fork(world: World): World {
  // Account balances and instances are replaced, never mutated in place.
  // VM dictionaries are persistent Immutable Maps.
  return {
    ...world,
    codes: world.codes.slice(),
    bank: new Map(world.bank),
    contracts: new Map(world.contracts),
  };
}

export function accounts(bank: Bank): Account[] {
  return Array.from(bank, ([address, funds]) => ({
    address,
    balances: Array.from(funds, ([denom, n]) => ({ denom, amount: n.toString() }))
      .filter((c) => c.amount !== '0')
      .sort((a, b) => (a.denom < b.denom ? -1 : 1)),
  }));
}

export function contract(world: World, address: string) {
  const instance = world.contracts.get(address);
  if (!instance) throw new EngineError('Unknown contract ' + address);
  return instance;
}

export function coins(input: Coin[]) {
  if (!Array.isArray(input)) throw new EngineError('Expected coins');
  return input.map((c) => {
    if (!str(c.denom)) throw new EngineError('Empty denomination');
    return { denom: c.denom, amount: integer(c.amount, 'U128').toString() };
  });
}

export function balances(input: Coin[]) {
  const map = new Map<string, bigint>();
  for (const { denom, amount } of coins(input)) {
    const total = (map.get(denom) ?? 0n) + BigInt(amount);
    if (total) map.set(denom, integer(String(total), 'U128').raw);
  }
  return map;
}

function event(type: string, fields: Record<string, string>): Event {
  return { type, attributes: Object.entries(fields).map(([key, value]) => ({ key, value })) };
}

function move(bank: Bank, from: string, to: string, funds: Coin[]): Event[] {
  if (!funds.some((c) => BigInt(c.amount) > 0n)) throw Error('Cannot transfer empty coins amount');
  if (!str(to)) throw Error('Missing recipient');
  const debit = new Map(bank.get(from));
  const credit = from === to ? debit : new Map(bank.get(to));
  for (const [denom, n] of balances(funds)) {
    const have = debit.get(denom) ?? 0n;
    if (have < n) throw Error('Cannot Sub with ' + have + ' and ' + n);
    debit.set(denom, have - n);
    credit.set(denom, integer(String((credit.get(denom) ?? 0n) + n), 'U128').raw);
  }
  bank.set(from, debit);
  bank.set(to, credit);
  return [
    event('transfer', {
      recipient: to,
      sender: from,
      amount: funds.map((c) => c.amount + c.denom).join(','),
    }),
  ];
}

function outgoing({ id, reply_on, msg }: any): Message {
  const base = { id, replyOn: reply_on };
  if (msg.bank?.send) {
    const { to_address, amount } = msg.bank.send;
    return { ...base, kind: 'send', target: to_address, funds: amount, msg: {} };
  }
  const init = msg.wasm?.instantiate;
  const exec = msg.wasm?.execute;
  if (init)
    return {
      ...base,
      kind: 'instantiate',
      target: '',
      codeId: init.code_id,
      admin: init.admin,
      label: init.label,
      funds: init.funds,
      msg: decode(init.msg),
    };
  if (exec)
    return {
      ...base,
      kind: 'execute',
      target: exec.contract_addr,
      funds: exec.funds,
      msg: decode(exec.msg),
    };
  throw Error('Unsupported Cosmos message');
}

// Instantiate replies carry protobuf MsgInstantiateContractResponse data.
// Field 1 is the new address. Field 2 is optional binary contract data.
function replyData(kind: string, address: string, data: string | null) {
  const out: number[] = [];
  function field(tag: number, value: Uint8Array) {
    out.push(tag);
    let len = value.length;
    while (len >= 128) {
      out.push((len & 127) | 128);
      len >>>= 7;
    }
    out.push(len);
    for (const b of value) out.push(b);
  }
  const init = kind === 'instantiate';
  if (init) field(10, new TextEncoder().encode(address));
  if (data) field(init ? 18 : 10, bytes(data));
  return out.length ? encodeBytes(Uint8Array.from(out)) : null;
}

function diff(address: string, before: Contract['state'], after: Contract['state']): Change[] {
  const changes: Change[] = [];
  if (before === after) return changes;
  function visit(a: any, b: any, path: string[]) {
    if (a === b) return;
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
        visit(Object.hasOwn(a, key) ? a[key] : null, Object.hasOwn(b, key) ? b[key] : null, [
          ...path,
          key,
        ]);
    } else changes.push({ address, path, before: a ?? null, after: b ?? null });
  }
  visit(before, after, []);
  return changes;
}

type Call = Omit<Message, 'id' | 'replyOn'>;
export function run(world: World, sender: string, call: Call): Result {
  const trace: TraceStep[] = [];
  const messages: Message[] = [];
  const events: Event[] = [];
  const address = call.target;

  function dispatch(sender: string, action: Call, depth: number): { address: string; data: any } {
    if (depth > 32 || trace.length >= 256) throw Error('Local call limit exceeded');
    const { kind, msg, funds } = action;
    let target = action.target;
    if (kind === 'instantiate') {
      const code = world.codes.find((c) => c.codeId === action.codeId);
      if (!code) throw Error('Unknown code ID ' + action.codeId);
      if (action.label === '') throw Error('Label is required on all contracts');
      target = 'contract' + world.contracts.size;
      world.contracts.set(target, {
        address: target,
        name: code.name,
        codeId: code.codeId,
        creator: sender,
        label: action.label ?? code.name,
        admin: action.admin ?? null,
        state: {},
        dict: emptyStorage(),
      });
    }

    if (kind === 'send') {
      events.push(...move(world.bank, sender, target, funds));
      return { address: target, data: null };
    }
    const instance = contract(world, target);
    if (funds.length) move(world.bank, sender, target, funds);
    if (kind === 'migrate') {
      if (instance.admin !== sender) throw Error('Only admin can migrate contract');
      // The release catalog has no migration entry points.
      throw Error('Migration is unavailable for the bundled examples');
    }
    if (kind !== 'execute' && kind !== 'instantiate' && kind !== 'reply' && kind !== 'query')
      throw Error('Unexpected entry point ' + kind);
    const code = codeFor(world.codes[instance.codeId - 1].source);
    const name = kind === 'execute' || kind === 'query' ? (Object.keys(msg ?? {})[0] ?? '') : kind;
    const handler = code.description.handlers.find(
      (h) =>
        h.kind === (kind === 'execute' ? 'exec' : kind) && (kind === 'reply' || h.name === name)
    );
    const step: TraceStep = {
      kind,
      depth,
      address: target,
      handler: handler?.name ?? name,
      span: handler?.span ?? new EngineError('').span,
      locals: {},
      events: [],
      messages: [],
      diff: [],
    };
    trace.push(step);
    try {
      const { value, dict } = invoke(
        code.module,
        instance.dict,
        target,
        world.block,
        kind,
        msg,
        { sender, funds },
        handler,
        (request) => {
          const smart = request.wasm?.smart;
          if (smart)
            return dispatch(
              target,
              { kind: 'query', target: smart.contract_addr, funds: [], msg: decode(smart.msg) },
              depth + 1
            ).data;
          const balance = request.bank?.balance;
          if (balance)
            return binary(
              JSON.stringify({
                amount: {
                  denom: balance.denom,
                  amount: String(world.bank.get(balance.address)?.get(balance.denom) ?? 0n),
                },
              })
            );
          throw Error('Unsupported chain query');
        }
      );
      if (kind === 'query') return { address: target, data: value };
      const nextState =
        dict === instance.dict ? instance.state : state(dict, code.description.state);
      world.contracts.set(target, { ...instance, dict, state: nextState });
      step.diff = diff(target, instance.state, nextState);
      const fields: Record<string, string> = { _contract_address: target };
      if (kind === 'instantiate') fields.code_id = String(instance.codeId);
      if (kind === 'reply') fields.mode = 'handle_success';
      step.events.push(event(kind, fields));
      function emit(type: string, attributes: Event['attributes']) {
        step.events.push({
          type,
          attributes: [{ key: '_contract_address', value: target }, ...attributes],
        });
      }
      if (value.attributes.length) emit('wasm', value.attributes);
      for (const e of value.events) emit('wasm-' + e.type, e.attributes);
      events.push(...step.events);
      let data = value.data;
      for (const sub of value.messages) {
        const next = outgoing(sub);
        messages.push(next);
        step.messages.push(next);
        const start = events.length;
        if (next.replyOn !== 'never' && next.replyOn !== 'success')
          throw Error('Unsupported reply mode ' + next.replyOn);
        const result = dispatch(target, next, depth + 1);
        if (next.replyOn === 'success') {
          const ok = {
            events: events.slice(start),
            data: replyData(next.kind, result.address, result.data),
          };
          const response = dispatch(
            target,
            { kind: 'reply', target, msg: { id: next.id, result: { ok } }, funds: [] },
            depth + 1
          );
          data = response.data ?? data;
        }
      }
      return { address: target, data };
    } catch (e) {
      step.error = (e as Error).message;
      throw e;
    }
  }

  try {
    if (call.kind !== 'query') {
      if (!sender || world.contracts.has(sender)) throw Error('Expected an account sender');
      if (!world.bank.has(sender)) world.bank.set(sender, new Map());
    }
    const result = dispatch(sender, call, 0);
    const data = call.kind === 'query' ? decode(result.data) : result.data;
    return { ok: true, address: result.address, data, events, messages, trace };
  } catch (e) {
    const last = trace.findLast((s) => s.error);
    const error = (e as Error).message;
    if (last) {
      const diff = trace
        .flatMap((s) => s.diff)
        .reverse()
        .map((d) => ({ ...d, before: d.after, after: d.before }));
      trace.push({ ...last, kind: 'rollback', events: [], messages: [], diff, error });
    }
    return {
      ok: false,
      address,
      data: null,
      events: [],
      messages: [],
      trace,
      error,
      span: last?.span ?? new EngineError(error).span,
    };
  }
}
