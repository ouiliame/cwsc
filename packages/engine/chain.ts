import {
  EngineError,
  type Account,
  type Block,
  type Bindings,
  type Code,
  type Coin,
  type Contract,
  type Event,
  type HistoryEntry,
  type InstantiateOptions,
  type Message,
  type Result,
  type TraceStep,
  type Transaction,
} from './api';
import { parse, type Program } from './program';
import { run } from './interpreter';
import {
  coins,
  type Callback,
  type Host,
  makeEvent,
  replyData,
} from './messages';
import {
  copy,
  bytes,
  dictionary,
  Failure,
  integer,
  json,
  located,
  record,
  requireValue,
  str,
  unsupported,
} from './value';

type Action =
  | { kind: 'account'; address: string; balances: Coin[] }
  | { kind: 'storeCode'; source: string }
  | { kind: 'advanceBlock'; seconds: number }
  | { kind: 'transaction'; sender: string; message: Message };

type World = {
  block: Block;
  programs: Program[];
  contracts: Map<string, Contract>;
  bank: Map<string, Map<string, bigint>>;
  txCount: number;
  history: Map<string, { height: bigint; previous: any }[]>;
};
type Revision = { world: World; action: Action; entry: HistoryEntry };

function natural(n: number) {
  requireValue(
    Number.isSafeInteger(n) && n >= 0,
    'Expected a nonnegative safe integer'
  );
  return n;
}
function checkBlock({ chainId, height, time }: Block) {
  requireValue(str(chainId).length > 0, 'Empty chain ID');
  natural(height);
  natural(time);
  requireValue(
    BigInt(time) * 1_000_000_000n < 1n << 64n,
    'Block time overflow'
  );
  return { chainId, height, time };
}
function blank(
  kind: string,
  target: string,
  msg: any,
  funds: Coin[] = []
): Message {
  return { kind, target, msg, funds, replyOn: 'never', id: 0 };
}

function balance(world: World, address: string, denom: string) {
  return String(world.bank.get(address)?.get(denom) ?? 0n);
}
function balances(wallet = new Map<string, bigint>()): Coin[] {
  return Array.from(wallet, ([denom, amount]) => ({
    denom,
    amount: String(amount),
  })).sort((a, b) => (a.denom < b.denom ? -1 : a.denom > b.denom ? 1 : 0));
}
function contract(world: World, address: string) {
  const c = world.contracts.get(address);
  requireValue(c, 'Unknown contract ' + address);
  return c;
}
function code(world: World, id: number) {
  const p = world.programs[natural(id) - 1];
  requireValue(p, 'Unknown code ID ' + id);
  return p;
}

// Each submessage starts with its own maps. A write replaces the affected
// account or contract. The parent world is still available to an error reply.
function branch(world: World): World {
  return {
    ...world,
    bank: new Map(world.bank),
    history: new Map(world.history),
    contracts: new Map(world.contracts),
  };
}
function credit(wallet: Map<string, bigint>, coin: Coin) {
  const amount = (wallet.get(coin.denom) ?? 0n) + BigInt(coin.amount);
  if (amount) wallet.set(coin.denom, integer(amount.toString(), 'U128').raw);
}

class Execution implements Host {
  readonly trace: TraceStep[] = [];
  private steps = 0;
  constructor(
    public world: World,
    readonly bindings: Bindings
  ) {}
  get block() {
    return this.world.block;
  }
  checkpoint(key: string, previous: any) {
    const changes = this.world.history.get(key) ?? [];
    const height = BigInt(this.block.height);
    if (changes.at(-1)?.height !== height)
      this.world.history.set(key, [
        ...changes,
        { height, previous: copy(previous) },
      ]);
  }
  historical(key: string, height: bigint, current: any) {
    const first = this.world.history
      .get(key)
      ?.find((change) => change.height >= height);
    return copy(first ? first.previous : current);
  }
  tick(depth: number) {
    if (depth > 32 || ++this.steps > 50000 || this.trace.length >= 5000)
      unsupported('execution beyond the simulation limit');
  }
  balance(address: string, denom: string) {
    return balance(this.world, address, denom);
  }
  allBalances(address: string) {
    return balances(this.world.bank.get(address));
  }
  supply(denom: string) {
    let total = 0n;
    for (const wallet of this.world.bank.values())
      total += wallet.get(denom) ?? 0n;
    return String(total);
  }
  program(address: string) {
    return code(this.world, contract(this.world, address).codeId);
  }
  query(address: string, msg: any, depth: number) {
    this.tick(depth);
    const state = contract(this.world, address).state;
    return copy(
      run(
        {
          host: this,
          address,
          state,
          program: this.program(address),
          depth,
          readOnly: true,
        },
        'query',
        msg
      ).value
    );
  }

  private transfer(sender: string, target: string | null, funds: Coin[]) {
    const from = new Map(this.world.bank.get(sender));
    requireValue(
      funds.some((c) => BigInt(c.amount) > 0n),
      'Cannot transfer empty coins amount'
    );
    for (const c of funds) {
      const amount = BigInt(c.amount),
        have = from.get(c.denom) ?? 0n;
      requireValue(
        have >= amount,
        'Cannot Sub with ' + have + ' and ' + amount
      );
      if (have === amount) from.delete(c.denom);
      else from.set(c.denom, have - amount);
    }
    this.world.bank.set(sender, from);
    if (target !== null) {
      requireValue(str(target).length, 'Missing recipient');
      const to = new Map(this.world.bank.get(target));
      for (const coin of funds) credit(to, coin);
      this.world.bank.set(target, to);
    }
  }

  private rollback(start: number, error: EngineError) {
    const steps = this.trace.slice(start);
    const last = steps.at(-1);
    if (!last) return;
    const diff = steps
      .reverse()
      .flatMap((s) =>
        [...s.diff]
          .reverse()
          .map((d) => ({ ...d, before: d.after, after: d.before }))
      );
    this.trace.push({
      ...last,
      kind: 'rollback',
      span: error.span.end ? error.span : last.span,
      diff,
      events: [],
      messages: [],
      error: error.message,
    });
  }

  private dispatch(
    sender: string,
    m: Message,
    depth: number,
    reply?: Callback
  ): { address: string; data: string | null; events: Event[] } {
    this.tick(depth);
    const kind = m.kind;
    let address = m.target;
    if (kind === 'custom' || kind === 'stargate') {
      const ok =
        kind === 'custom'
          ? this.bindings.customMessage?.(sender, json(m.msg))
          : this.bindings.stargate?.(sender, m.target, m.msg);
      requireValue(ok, 'No accepting ' + kind + ' binding');
      return { address: sender, data: null, events: [] };
    }
    if (kind === 'send' || kind === 'burn') {
      this.transfer(sender, kind === 'burn' ? null : address, m.funds);
      const events =
        kind === 'burn'
          ? []
          : [
              makeEvent('transfer', {
                recipient: address,
                sender,
                amount: m.funds.map((c) => c.amount + c.denom).join(','),
              }),
            ];
      return { address, data: null, events };
    }

    const attrs: Record<string, string> = dictionary();
    let instance: Contract;
    if (kind === 'instantiate') {
      const program = code(this.world, m.codeId!);
      // Match cw-multi-test 0.20's default AddressGenerator. A real chain
      // derives its own address from the creator, checksum and salt.
      address = 'contract' + this.world.contracts.size;
      if (m.salt !== undefined) {
        const salt = bytes(m.salt);
        requireValue(
          salt.length >= 1 && salt.length <= 64,
          'Invalid salt length'
        );
        address =
          'contract' +
          Array.from(salt, (n) => n.toString(16).padStart(2, '0')).join('');
      }
      requireValue(
        !this.world.contracts.has(address),
        'Contract already exists'
      );
      requireValue(str(m.label).length, 'Label is required on all contracts');
      instance = {
        address,
        name: program.description.name,
        creator: sender,
        codeId: m.codeId!,
        admin: m.admin ?? null,
        label: m.label!,
        state: dictionary(),
      };
    } else {
      const prev = contract(this.world, address);
      instance = { ...prev, state: copy(prev.state) };
      if (kind === 'migrate') {
        const next = code(this.world, m.codeId!);
        requireValue(
          instance.admin === sender,
          'Only admin can migrate contract'
        );
        instance.codeId = m.codeId!;
        instance.name = next.description.name;
        const legacy = new Set(
          [...next.slots.values()]
            .filter((s) => s.keyAnnotation === 'legacy')
            .map((s) => s.namespace)
        );
        for (const slot of next.slots.values()) {
          const name = slot.namespace;
          if (legacy.has(name)) continue;
          if (!Object.hasOwn(instance.state, name)) continue;
          const existing = json(instance.state[name]);
          if (slot.$kind === 'StateMapDefn') {
            requireValue(record(existing), 'Incompatible stored map ' + name);
            for (const k of Object.keys(existing))
              instance.state[name][k] = next.cast(existing[k], slot.ty, true);
          } else instance.state[name] = next.cast(existing, slot.ty, true);
        }
      }
    }
    this.world.contracts.set(address, instance);
    attrs._contract_address = address;
    if (kind === 'instantiate' || kind === 'migrate')
      attrs.code_id = String(instance.codeId);
    if (reply)
      attrs.mode =
        reply.error === undefined ? 'handle_success' : 'handle_failure';
    if (m.funds.length) this.transfer(sender, address, m.funds);
    // cw-multi-test discards the bank event for attached funds. Explicit
    // bank sends above do produce a transfer event.
    const program = this.program(address);
    const { frame } = run(
      {
        host: this,
        program,
        address,
        depth,
        state: instance.state,
        readOnly: false,
        reply,
        sender:
          kind === 'execute' || kind === 'instantiate' ? sender : undefined,
        funds: m.funds,
      },
      kind === 'execute' ? 'exec' : kind,
      m.msg
    );

    const events = [makeEvent(kind, attrs), ...frame.events];
    let data = frame.data;
    for (const { message: sub, span } of frame.queue) {
      const parent = this.world;
      const start = this.trace.length;
      this.world = branch(parent);
      let callback: Callback;
      try {
        const child = this.dispatch(address, sub, depth + 1);
        events.push(...child.events);
        if (sub.replyOn !== 'always' && sub.replyOn !== 'success') continue;
        callback = {
          id: sub.id,
          events: child.events,
          data: replyData(sub.kind, child.address, child.data),
        };
        if (sub.kind === 'instantiate')
          callback.instance = {
            contract_address: child.address,
            data: child.data,
          };
      } catch (e) {
        const error = located(e, span);
        this.world = parent;
        if (
          !(error instanceof Failure) ||
          (sub.replyOn !== 'always' && sub.replyOn !== 'error')
        )
          throw error;
        this.rollback(start, error);
        callback = { id: sub.id, error: error.message, data: null, events: [] };
      }
      // A failed callback propagates to this frame's caller. It must never
      // trigger the same error handler a second time.
      try {
        const response = this.dispatch(
          address,
          blank('reply', address, {}),
          depth + 1,
          callback
        );
        events.push(...response.events);
        data = response.data ?? data;
      } catch (e) {
        throw located(e, span);
      }
    }
    return { address, events, data };
  }

  result(action: { sender: string; message: Message }): Result {
    const { sender, message: m } = action;
    const address = m.target;
    const trace = this.trace;
    try {
      if (m.kind === 'query') {
        const data = json(this.query(address, m.msg, 0));
        return { address, ok: true, data, events: [], messages: [], trace };
      }
      requireValue(
        sender.length && !this.world.contracts.has(sender),
        'Expected an account sender'
      );
      if (!this.world.bank.has(sender)) this.world.bank.set(sender, new Map());
      const result = this.dispatch(sender, m, 0);
      return {
        ...result,
        ok: true,
        trace,
        messages: trace.flatMap((s) => s.messages),
      };
    } catch (e) {
      const error = e instanceof EngineError ? e : new EngineError(String(e));
      this.rollback(0, error);
      return {
        address,
        ok: false,
        data: null,
        events: [],
        messages: [],
        trace,
        error: error.message,
        span: error.span,
      };
    }
  }
}

export class Chain {
  private readonly genesis: World;
  private readonly revisions: Revision[] = [];
  private cursor = 0;
  constructor(
    options: Partial<Block> = {},
    private readonly bindings: Bindings = {}
  ) {
    const block = checkBlock({
      chainId: 'local-1',
      height: 1,
      time: 1700000000,
      ...options,
    });
    this.genesis = {
      block,
      programs: [],
      contracts: new Map(),
      bank: new Map(),
      txCount: 0,
      history: new Map(),
    };
  }
  private get world() {
    return this.cursor ? this.revisions[this.cursor - 1].world : this.genesis;
  }
  get block(): Block {
    return { ...this.world.block };
  }
  get codes(): Code[] {
    return this.world.programs.map((p, i) => ({
      codeId: i + 1,
      source: p.source,
      name: p.description.name,
    }));
  }
  get contracts(): Contract[] {
    return json(Array.from(this.world.contracts.values()));
  }
  get accounts(): Account[] {
    return Array.from(this.world.bank, ([address, wallet]) => ({
      address,
      balances: balances(wallet),
    }));
  }
  get history(): HistoryEntry[] {
    return json(this.revisions.slice(0, this.cursor).map((r) => r.entry));
  }
  get transactions(): Transaction[] {
    return this.history.flatMap((h) => (h.tx ? [h.tx] : []));
  }
  get events(): Event[] {
    return this.transactions.flatMap((tx) => tx.events);
  }
  balance(address: string, denom: string) {
    return balance(this.world, address, denom);
  }
  state(address: string): Record<string, any> {
    return json(contract(this.world, address).state);
  }
  source(address: string) {
    return code(this.world, contract(this.world, address).codeId).source;
  }
  snapshot() {
    return this.cursor;
  }
  restore(position: number) {
    requireValue(
      natural(position) <= this.revisions.length,
      'Unknown snapshot'
    );
    this.cursor = position;
  }
  private save(action: Action, world: World, tx?: Transaction) {
    this.revisions.length = this.cursor;
    const entry: HistoryEntry = {
      position: ++this.cursor,
      kind: tx?.kind ?? action.kind,
      block: world.block,
    };
    if (tx) entry.tx = tx;
    this.revisions.push({ action, world, entry });
  }
  account(address: string, balances: Coin[] = []) {
    requireValue(
      str(address).length && !this.world.contracts.has(address),
      'Expected an account address'
    );
    const world = branch(this.world);
    balances = coins(balances);
    const wallet = new Map<string, bigint>();
    for (const coin of balances) credit(wallet, coin);
    world.bank.set(address, wallet);
    this.save({ kind: 'account', address, balances }, world);
  }
  advanceBlock(seconds = 5) {
    const block = checkBlock({
      ...this.block,
      height: this.block.height + 1,
      time: this.block.time + natural(seconds),
    });
    this.save({ kind: 'advanceBlock', seconds }, { ...this.world, block });
    return this.block;
  }
  storeCode(source: string) {
    const programs = [...this.world.programs, parse(str(source))];
    this.save({ kind: 'storeCode', source }, { ...this.world, programs });
    return programs.length;
  }
  private transact(sender: string, message: Message): Transaction {
    const action: Action = {
      kind: 'transaction',
      sender: str(sender),
      message: json(message),
    };
    const world = this.world;
    const execution = new Execution(branch(world), this.bindings);
    const result = execution.result(action);
    const id = world.txCount + 1;
    const tx = {
      ...result,
      kind: message.kind,
      sender,
      block: world.block,
      msg: action.message.msg,
      funds: action.message.funds,
      id,
      position: this.cursor + 1,
    };
    this.save(
      action,
      { ...(result.ok ? execution.world : world), txCount: id },
      tx
    );
    return json(tx);
  }
  instantiate(
    sender: string,
    codeId: number,
    msg: any,
    options: InstantiateOptions = {}
  ) {
    const label =
      options.label ??
      this.world.programs[codeId - 1]?.description.name ??
      'contract';
    return this.transact(sender, {
      ...blank('instantiate', '', msg, coins(options.funds ?? [])),
      codeId,
      label,
      admin: options.admin ?? null,
    });
  }
  execute(sender: string, address: string, msg: any, funds: Coin[] = []) {
    return this.transact(sender, blank('execute', address, msg, coins(funds)));
  }
  /** Deliver a host callback. Contracts cannot construct this transaction. */
  sudo(address: string, msg: unknown) {
    return this.transact('host', blank('sudo', address, msg));
  }
  migrate(sender: string, address: string, codeId: number, msg: any) {
    return this.transact(sender, { ...blank('migrate', address, msg), codeId });
  }
  send(sender: string, address: string, funds: Coin[]) {
    return this.transact(sender, blank('send', address, {}, coins(funds)));
  }
  query(address: string, msg: any): Result {
    return json(
      new Execution(this.world, this.bindings).result({
        sender: '',
        message: blank('query', address, msg),
      })
    );
  }
  exportJSON() {
    return JSON.stringify({
      version: 1,
      genesis: this.genesis.block,
      cursor: this.cursor,
      actions: this.revisions.map((r) => r.action),
    });
  }
  replay() {
    return Chain.importJSON(this.exportJSON(), this.bindings);
  }
  static importJSON(text: string, bindings: Bindings = {}) {
    let log;
    try {
      log = JSON.parse(text);
    } catch {
      throw new EngineError('Invalid chain JSON');
    }
    requireValue(
      log?.version === 1 && Array.isArray(log.actions) && record(log.genesis),
      'Invalid chain log'
    );
    const chain = new Chain(checkBlock(log.genesis), bindings);
    for (const a of log.actions as Action[]) {
      requireValue(record(a), 'Invalid action');
      switch (a.kind) {
        case 'account':
          chain.account(a.address, a.balances);
          break;
        case 'storeCode':
          chain.storeCode(a.source);
          break;
        case 'advanceBlock':
          chain.advanceBlock(a.seconds);
          break;
        case 'transaction': {
          const m = a.message;
          requireValue(record(m), 'Invalid message');
          switch (m.kind) {
            case 'execute':
              chain.execute(a.sender, str(m.target), m.msg, m.funds);
              break;
            case 'instantiate':
              chain.instantiate(a.sender, natural(m.codeId!), m.msg, {
                label: str(m.label),
                admin: m.admin == null ? null : str(m.admin),
                funds: m.funds,
              });
              break;
            case 'sudo':
              chain.sudo(str(m.target), m.msg);
              break;
            case 'migrate':
              chain.migrate(a.sender, str(m.target), natural(m.codeId!), m.msg);
              break;
            case 'send':
              chain.send(a.sender, str(m.target), m.funds);
              break;
            default:
              throw new EngineError('Invalid transaction');
          }
          break;
        }
        default:
          throw new EngineError('Invalid action');
      }
    }
    chain.restore(log.cursor);
    return chain;
  }
}
