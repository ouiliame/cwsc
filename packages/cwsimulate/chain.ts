import {
  EngineError,
  type Block,
  type Coin,
  type Contract,
  type HistoryEntry,
  type InstantiateOptions,
  type Result,
  type Transaction,
} from '../engine/api.ts';
import { codeFor, registerExample } from './registry.ts';
import { accounts, balances, coins, contract, fork, run, type World } from './runtime.ts';

type Action =
  | { kind: 'account'; address: string; funds: Coin[] }
  | { kind: 'storeCode'; source: string; sha256: string }
  | { kind: 'advanceBlock'; seconds: number }
  | {
      kind: 'instantiate' | 'execute' | 'migrate' | 'send';
      sender: string;
      target: string;
      funds: Coin[];
      msg: any;
      codeId?: number;
      admin?: string | null;
      label?: string;
    };
type Frame = { world: World; action?: Action; tx?: Transaction; count: number };

function natural(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new EngineError('Expected a nonnegative integer');
  return n;
}

function blockTime(seconds: number) {
  if (BigInt(natural(seconds)) * 1_000_000_000n >= 1n << 64n)
    throw new EngineError('Block time overflow');
  return seconds;
}

export class Chain {
  private frames: Frame[];
  private cursor = 0;
  private get world() {
    return this.frames[this.cursor].world;
  }

  constructor({ chainId = 'local-1', height = 1, time = 1700000000 }: Partial<Block> = {}) {
    if (!chainId || typeof chainId !== 'string') throw new EngineError('Empty chain ID');
    const block = { chainId, height: natural(height), time: blockTime(time) };
    this.frames = [
      { world: { block, bank: new Map(), codes: [], contracts: new Map() }, count: 0 },
    ];
  }

  get block() {
    return { ...this.world.block };
  }
  get accounts() {
    return accounts(this.world.bank);
  }
  get codes() {
    return structuredClone(this.world.codes);
  }
  get contracts(): Contract[] {
    return structuredClone(
      Array.from(this.world.contracts.values(), ({ dict, ...instance }) => instance)
    );
  }
  get history(): HistoryEntry[] {
    return structuredClone(
      this.frames
        .slice(1, this.cursor + 1)
        .map(({ action, world, tx }, i) => ({
          position: i + 1,
          kind: action!.kind,
          block: world.block,
          ...(tx ? { tx } : {}),
        }))
    );
  }
  get transactions() {
    return this.history.flatMap((entry) => entry.tx ?? []);
  }
  get events() {
    return this.transactions.flatMap((tx) => tx.events);
  }

  balance(address: string, denom: string) {
    return String(this.world.bank.get(address)?.get(denom) ?? 0n);
  }
  state(address: string) {
    return structuredClone(contract(this.world, address).state);
  }
  source(address: string) {
    return this.world.codes[contract(this.world, address).codeId - 1].source;
  }

  account(address: string, funds: Coin[] = []) {
    this.apply({ kind: 'account', address, funds });
  }
  storeCode(input: string | Uint8Array | ArrayBuffer) {
    const source = typeof input === 'string' ? input : registerExample(input);
    this.apply({ kind: 'storeCode', source, sha256: codeFor(source).sha256 });
    return this.world.codes.length;
  }
  advanceBlock(seconds = 5) {
    this.apply({ kind: 'advanceBlock', seconds });
    return this.block;
  }
  instantiate(sender: string, codeId: number, msg: any, options: InstantiateOptions = {}) {
    const { admin = null, label, funds = [] } = options;
    return this.apply({
      kind: 'instantiate',
      sender,
      target: '',
      codeId,
      msg,
      admin,
      label,
      funds,
    })!;
  }
  execute(sender: string, target: string, msg: any, funds: Coin[] = []) {
    return this.apply({ kind: 'execute', sender, target, msg, funds })!;
  }
  migrate(sender: string, target: string, codeId: number, msg: any) {
    return this.apply({ kind: 'migrate', sender, target, codeId, msg, funds: [] })!;
  }
  send(sender: string, target: string, funds: Coin[]) {
    return this.apply({ kind: 'send', sender, target, funds, msg: {} })!;
  }
  query(target: string, msg: any): Result {
    return structuredClone(run(this.world, '', { kind: 'query', target, msg, funds: [] }));
  }

  snapshot() {
    return this.cursor;
  }
  restore(position: number) {
    if (natural(position) >= this.frames.length) throw new EngineError('Unknown snapshot');
    this.cursor = position;
  }
  // Version 1 is the engine's command log. The extra digest binds a stored
  // source to the exact release when both ends use this backend.
  exportJSON() {
    const actions = this.frames.slice(1).map(({ action }) => {
      if (!action) throw new EngineError('Missing simulation action');
      if (action.kind === 'advanceBlock') return action;
      if (action.kind === 'account')
        return { kind: action.kind, address: action.address, balances: action.funds };
      if (action.kind === 'storeCode') return action;
      const { sender, ...message } = action;
      return { kind: 'transaction', sender, message: { ...message, id: 0, replyOn: 'never' } };
    });
    return JSON.stringify({
      version: 1,
      genesis: this.frames[0].world.block,
      cursor: this.cursor,
      actions,
    });
  }
  static importJSON(text: string) {
    const saved = JSON.parse(text);
    if (saved?.version !== 1 || !saved.genesis || !Array.isArray(saved.actions))
      throw new EngineError('Invalid CWSimulate session');
    const chain = new Chain(saved.genesis);
    for (const a of saved.actions) {
      switch (a.kind) {
        case 'advanceBlock':
          chain.advanceBlock(a.seconds);
          break;
        case 'account':
          chain.account(a.address, a.balances);
          break;
        case 'storeCode': {
          if (a.sha256 !== undefined && a.sha256 !== codeFor(a.source).sha256)
            throw new EngineError('Wasm checksum changed since this session was saved');
          chain.storeCode(a.source);
          break;
        }
        case 'transaction': {
          const m = a.message;
          switch (m.kind) {
            case 'instantiate':
              chain.instantiate(a.sender, m.codeId, m.msg, m);
              break;
            case 'execute':
              chain.execute(a.sender, m.target, m.msg, m.funds);
              break;
            case 'migrate':
              chain.migrate(a.sender, m.target, m.codeId, m.msg);
              break;
            case 'send':
              chain.send(a.sender, m.target, m.funds);
              break;
            default:
              throw new EngineError('Invalid transaction');
          }
          break;
        }
        default:
          throw new EngineError('Unknown action');
      }
    }
    chain.restore(saved.cursor);
    return chain;
  }
  replay() {
    return Chain.importJSON(this.exportJSON());
  }

  private apply(input: Action) {
    const action = structuredClone(input);
    const world = fork(this.world);
    let count = this.frames[this.cursor].count;
    let tx: Transaction | undefined;
    switch (action.kind) {
      case 'account':
        if (
          !action.address ||
          typeof action.address !== 'string' ||
          world.contracts.has(action.address)
        )
          throw new EngineError('Expected an account address');
        world.bank.set(action.address, balances(action.funds));
        break;
      case 'advanceBlock':
        world.block = {
          ...world.block,
          height: natural(world.block.height + 1),
          time: blockTime(world.block.time + natural(action.seconds)),
        };
        break;
      case 'storeCode': {
        const { source } = action;
        const { description } = codeFor(source);
        world.codes.push({ codeId: world.codes.length + 1, name: description.name, source });
        break;
      }
      case 'execute':
      case 'instantiate':
      case 'send':
      case 'migrate': {
        action.funds = coins(action.funds);
        if (action.kind === 'instantiate')
          action.label ??= world.codes[action.codeId! - 1]?.name ?? 'contract';
        const { sender, kind, funds, msg } = action;
        if (typeof sender !== 'string') throw new EngineError('Expected an account sender');
        const result = run(world, sender, action);
        tx = {
          ...result,
          kind,
          sender,
          funds,
          msg,
          id: ++count,
          position: this.cursor + 1,
          block: this.block,
        };
        break;
      }
      default:
        throw new EngineError('Unknown simulation action');
    }
    // Failed transactions have receipts and the exact pre-transaction world.
    const next = { world: tx && !tx.ok ? this.world : world, action, tx, count };
    this.cursor += 1;
    this.frames.length = this.cursor;
    this.frames.push(next);
    return structuredClone(tx);
  }
}
