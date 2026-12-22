import { strictEqual } from 'node:assert/strict';
import type { Block, Chain, Coin, Result, TraceStep } from '../engine';
import type { Metrics } from './metrics';

type Message = Record<string, unknown>;
export type Snapshot = {
  state: Record<string, unknown>;
  bank: Record<string, Coin[]>;
  block: Block;
};
export type Call = {
  kind: 'instantiate' | 'execute' | 'query';
  sender: string;
  msg: Message;
  funds: Coin[];
  block: Block;
};
export type Receipt = {
  call: Call;
  result: Pick<Result, 'data' | 'events'> & { error: string | null };
  trace: TraceStep[];
  snapshot?: Snapshot;
};

export interface Context {
  readonly address: string;
  readonly block: Block;
  account(address: string, funds: Coin[]): void;
  instantiate(sender?: string, msg?: Message, funds?: Coin[]): void;
  execute(sender: string, msg: Message, funds?: Coin[]): void;
  reject(sender: string, msg: Message, error: string, funds?: Coin[]): void;
  rejectInit(sender: string, msg: Message, error: string, funds?: Coin[]): void;
  query<T = unknown>(msg: Message): T;
  rejectQuery(msg: Message, error: string): void;
  balance(address: string, denom: string): string;
  advance(seconds?: number): void;
  snapshot(): Snapshot;
  matchSnapshot(name: string): void;
}

export class Trial implements Context {
  readonly calls: Receipt[] = [];
  readonly initial = new Map<string, Coin[]>();
  private instance?: string;
  constructor(
    private chain: Chain,
    private codeId: number,
    readonly metrics: Metrics,
    private count: boolean,
    private rust: boolean,
    private match: (key: string, snapshot: Snapshot) => void
  ) {}

  get block() {
    return this.chain.block;
  }
  get address() {
    if (!this.instance)
      throw Error('Expected an instance. Call t.instantiate() first.');
    return this.instance;
  }
  account(address: string, funds: Coin[]) {
    if (this.calls.length)
      throw Error('Account funding belongs before the first call');
    this.chain.account(address, funds);
    this.initial.set(address, structuredClone(funds));
  }
  advance(seconds = 5) {
    this.chain.advanceBlock(seconds);
  }
  balance(address: string, denom: string) {
    return this.chain.balance(address, denom);
  }
  snapshot() {
    return {
      state: this.instance ? this.chain.state(this.instance) : {},
      bank: Object.fromEntries(
        this.chain.accounts.map((a) => [a.address, a.balances])
      ),
      block: this.block,
    };
  }
  matchSnapshot(name: string) {
    this.match(name, this.snapshot());
  }

  private call(
    kind: Call['kind'],
    sender: string,
    msg: Message,
    funds: Coin[],
    expected?: string
  ) {
    if (kind === 'instantiate' && this.instance)
      throw Error('A case uses one contract instance');
    const call: Call = {
      kind,
      sender,
      msg: structuredClone(msg),
      funds: structuredClone(funds),
      block: this.block,
    };
    const res =
      kind === 'query'
        ? this.chain.query(this.address, msg)
        : kind === 'execute'
          ? this.chain.execute(sender, this.address, msg, funds)
          : this.chain.instantiate(sender, this.codeId, msg, { funds });
    if (res.ok && kind === 'instantiate') this.instance = res.address;
    const trace = this.metrics.record(res.trace, this.count);
    const result = {
      data: res.data,
      events: res.events,
      error: res.error ?? null,
    };
    this.calls.push({
      call,
      result,
      trace,
      snapshot: this.rust ? this.snapshot() : undefined,
    });
    if (res.error?.startsWith('Unsupported')) throw Error(res.error);
    if (expected === undefined && !res.ok)
      throw Error(`${kind} failed: ${res.error}`);
    if (expected !== undefined) strictEqual(result.error, expected);
    return res.data;
  }
  instantiate(sender = 'alice', msg: Message = {}, funds: Coin[] = []) {
    this.call('instantiate', sender, msg, funds);
  }
  rejectInit(sender: string, msg: Message, error: string, funds: Coin[] = []) {
    this.call('instantiate', sender, msg, funds, error);
  }
  execute(sender: string, msg: Message, funds: Coin[] = []) {
    this.call('execute', sender, msg, funds);
  }
  reject(sender: string, msg: Message, error: string, funds: Coin[] = []) {
    this.call('execute', sender, msg, funds, error);
  }
  query<T = unknown>(msg: Message): T {
    return this.call('query', '', msg, []) as T;
  }
  rejectQuery(msg: Message, error: string) {
    this.call('query', '', msg, [], error);
  }
}

export function formatTrace(trial: Trial, last = trial.calls.length) {
  const out: string[] = [];
  const from = Math.max(0, last - 8);
  if (from) out.push(`    … ${from} earlier calls`);
  for (let i = from; i < last; i++) {
    const { call, trace, result } = trial.calls[i];
    const { sender, kind, msg, funds, block } = call;
    out.push(
      `    ${i + 1}. height ${block.height}  ${sender ? sender + ' → ' : ''}${kind} ${JSON.stringify(msg)}` +
        (funds.length ? ' + ' + JSON.stringify(funds) : '') +
        (result.error
          ? '  rejected ' + result.error
          : kind === 'query'
            ? '  → ' + JSON.stringify(result.data)
            : '')
    );
    if (trace.length > 16)
      out.push(`       … ${trace.length - 16} earlier steps`);
    for (const step of trace.slice(-16)) {
      const { file, line, column, text } = trial.metrics.location(step.span);
      const label = step.kind === 'rollback' ? 'rollback' : step.handler;
      out.push(
        `       ${'  '.repeat(step.depth)}${file}:${line}:${column}  ${label}  ${text.trim()}`
      );
      for (const d of step.diff)
        out.push(
          `         ${d.path.join('.')}  ${JSON.stringify(d.before)} → ${JSON.stringify(d.after)}`
        );
      for (const m of step.messages)
        out.push(`         ${m.kind} → ${m.target} ${JSON.stringify(m.msg)}`);
    }
  }
  return out.join('\n');
}
