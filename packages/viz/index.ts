import type { Account, Coin, Contract, Message, Result, Transaction } from '../engine/api';

export type View = 'messages' | 'storage' | 'flow' | 'chart' | 'amm' | 'lending' | 'votes';
export type Metric = { address: string } & (
  { query: object; path?: string } | { state: string } | { denom: string }
);
export type Controls = Record<string, number>;
type Parameter = { label: string; min: number; max: number; value: number; step: number };
type Step = {
  sender: string;
  label: string;
  funds?: Coin[];
  seconds?: number;
} & ({ code: number; msg: object } | { address: string; msg?: object });
export interface Scenario {
  id: string;
  title: string;
  description: string;
  sources: string[];
  wasm?: string[];
  actors: Record<string, Coin[]>;
  steps: Step[];
  parameters?: Record<string, Parameter>;
  metrics?: Record<string, Metric>;
  amm?: { x: string; y: string };
  lending?: { accounts: Record<string, string>; line: number };
  votes?: { choices: Record<string, string> };
  view?: View;
  focus?: number;
}
export type Bundle = { scenario: Scenario; sources: string[] };
export interface Engine {
  account(address: string, coins: Coin[]): void;
  storeCode(source: string): number;
  advanceBlock(seconds?: number): unknown;
  instantiate(sender: string, code: number, msg: object, options: { funds: Coin[] }): Transaction;
  execute(sender: string, address: string, msg: object, funds: Coin[]): Transaction;
  send(sender: string, address: string, funds: Coin[]): Transaction;
  query(address: string, msg: object): Result;
  snapshot(): number;
  restore(position: number): void;
  readonly accounts: Account[];
  readonly contracts: Contract[];
}
export type Frame = {
  tx: Transaction;
  contracts: Contract[];
  accounts: Account[];
  values: Record<string, string | null>;
};
export type Run = { frames: Frame[]; controls: Controls };
export const defaults = (s: Scenario): Controls =>
  Object.fromEntries(Object.entries(s.parameters ?? {}).map(([key, p]) => [key, p.value]));

export function checkControls(s: Scenario, values: Controls) {
  for (const [name, p] of Object.entries(s.parameters ?? {})) {
    const n = values[name];
    if (
      ![p.min, p.max, p.step, n].every(Number.isSafeInteger) ||
      p.step <= 0 ||
      n < p.min ||
      n > p.max ||
      (n - p.min) % p.step !== 0
    )
      throw Error('Invalid setting for ' + name);
  }
}
function resolveStep(step: Step, values: Controls): Step {
  return JSON.parse(
    JSON.stringify(step, (_key, item) => {
      if (typeof item !== 'string') return item;
      const match = /^\$([\w-]+)(:string)?$/.exec(item);
      if (!match) return item;
      if (!Object.hasOwn(values, match[1])) throw Error('Unknown parameter ' + item);
      return match[2] ? String(values[match[1]]) : values[match[1]];
    })
  );
}
function send(chain: Engine, step: Step) {
  const { sender, msg, funds = [] } = step;
  if ('code' in step) return chain.instantiate(sender, step.code, step.msg, { funds });
  return msg === undefined
    ? chain.send(sender, step.address, funds)
    : chain.execute(sender, step.address, msg, funds);
}

// Keep exact wire values in the table. Convert to floating point only for drawing.
export function reading(chain: Engine, frame: Frame, metric: Metric): string | null {
  const target = metric.address;
  if ('denom' in metric)
    return (
      frame.accounts
        .find((a) => a.address === target)
        ?.balances.find((c) => c.denom === metric.denom)?.amount ?? '0'
    );
  const instance = frame.contracts.find((c) => c.address === target);
  if (!instance) return null;
  let value: unknown = instance.state;
  if ('query' in metric) {
    const answer = chain.query(target, metric.query);
    if (!answer.ok) return null;
    value = answer.data;
  }
  const path = 'state' in metric ? metric.state : metric.path;
  for (const key of path ? path.split('.') : []) {
    if (value == null || typeof value !== 'object' || !Object.hasOwn(value, key)) return null;
    value = (value as Record<string, unknown>)[key];
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? value : null;
}

// The chain owns the history cursor. Fork at the first changed input and keep
// the previous detached frames available for comparison, including failures.
export class Recorder {
  private start: number;
  private frames: Frame[] = [];
  private commands: Step[] = [];
  constructor(
    private chain: Engine,
    private bundle: Bundle
  ) {
    for (const [actor, coins] of Object.entries(bundle.scenario.actors))
      chain.account(actor, coins);
    for (const source of bundle.sources) chain.storeCode(source);
    this.start = chain.snapshot();
  }
  run(controls = defaults(this.bundle.scenario)): Run {
    const {
      chain,
      bundle: { scenario: s },
    } = this;
    checkControls(s, controls);
    const steps = s.steps.map((step) => resolveStep(step, controls));
    const first = steps.findIndex(
      (step, i) => JSON.stringify(step) !== JSON.stringify(this.commands[i])
    );
    if (first >= 0) {
      this.commands = this.commands.slice(0, first);
      this.frames = this.frames.slice(0, first);
      chain.restore(this.frames.at(-1)?.tx.position ?? this.start);
      for (const step of steps.slice(first)) {
        if (this.frames.length) chain.advanceBlock(step.seconds);
        const tx = send(chain, step);
        const frame: Frame = {
          tx,
          accounts: chain.accounts,
          contracts: chain.contracts,
          values: {},
        };
        frame.values = Object.fromEntries(
          Object.entries(s.metrics ?? {}).map(([k, m]) => [k, reading(chain, frame, m)])
        );
        this.frames.push(frame);
        this.commands.push(step);
      }
    }
    return { frames: this.frames.slice(), controls: { ...controls } };
  }
  // Reissue a read-only query against each exact snapshot. A failed query
  // must leave a gap and must never move the next branch point.
  series(metric: Metric) {
    const end = this.chain.snapshot();
    try {
      return this.frames.map((frame) => {
        this.chain.restore(frame.tx.position);
        return reading(this.chain, frame, metric);
      });
    } finally {
      this.chain.restore(end);
    }
  }
}

export function balances(run: Run): Record<string, (string | null)[]> {
  const all = new Map<string, Set<string>>();
  for (const frame of run.frames)
    for (const a of frame.accounts)
      for (const c of a.balances) {
        if (!all.has(a.address)) all.set(a.address, new Set());
        all.get(a.address)!.add(c.denom);
      }
  return Object.fromEntries(
    [...all].flatMap(([address, denoms]) =>
      [...denoms].map((denom) => [
        address + ' · ' + denom,
        run.frames.map(
          (f) =>
            f.accounts.find((a) => a.address === address)?.balances.find((c) => c.denom === denom)
              ?.amount ?? '0'
        ),
      ])
    )
  );
}

// Only committed entry events can confirm delivery. A trace alone can
// include an attempted child call that an error reply subsequently undid.
function delivered(tx: Transaction) {
  const result = new Map<number, { sender: string; funds: Coin[] }>();
  const queue: Message[][] = [];
  const owners: string[] = [];
  let cursor = 0;
  for (const step of tx.trace) {
    const kind = kinds[step.kind],
      depth = step.depth;
    if (kind) {
      owners[depth] = step.address;
      queue[depth] = [];
      if (kind === 'execute' || kind === 'instantiate' || kind === 'reply') {
        const parent = queue[depth - 1];
        const child = kind !== 'reply' && parent?.shift();
        const index = tx.events.findIndex(
          (e, i) =>
            i >= cursor &&
            e.type === kind &&
            e.attributes.some((a) => a.key === '_contract_address' && a.value === step.address)
        );
        if (index >= 0 && !step.error) {
          cursor = index + 1;
          if (
            child &&
            child.kind === kind &&
            (!child.target || child.target === step.address) &&
            child.funds.length
          ) {
            result.set(index, { sender: owners[depth - 1], funds: child.funds });
          }
        }
      }
    }
    queue[depth]?.push(
      ...step.messages.filter((m) => m.kind === 'execute' || m.kind === 'instantiate')
    );
  }
  return result;
}

export type Transfer = {
  operation: string;
  block: number;
  from: string;
  to: string;
  amount: string;
  asset: string;
};
export function transfers({ tx, contracts }: Frame): Transfer[] {
  if (!tx.ok) return [];
  const rows: Transfer[] = [];
  function add(from: string, to: string, amount: string, asset: string, operation = 'transfer') {
    if (from && to && amount && asset)
      rows.push({ operation, block: tx.block.height, from, to, amount, asset });
  }
  // Neither host emits a transfer event for funds attached to a call.
  // A direct bank send, however, already has one and must count only once.
  if (tx.kind !== 'send')
    for (const c of tx.funds) add(tx.sender, tx.address, c.amount, c.denom, 'funds');
  const children = delivered(tx);
  for (const [i, event] of tx.events.entries()) {
    const a = Object.fromEntries(event.attributes.map((p) => [p.key, p.value]));
    const child = children.get(i);
    if (child)
      for (const c of child.funds)
        add(child.sender, a._contract_address, c.amount, c.denom, 'funds');
    if (event.type === 'transfer') {
      for (const coin of a.amount.split(',')) {
        const parts = /^(\d+)([^\d].*)$/.exec(coin);
        if (parts) add(a.sender, a.recipient, parts[1], parts[2]);
      }
    }
    const token = contracts.find((c) => c.address === a._contract_address);
    const symbol = token?.state.token_info?.symbol;
    if (!symbol) continue;
    if (event.type === 'wasm-transfer')
      add(a.sender ?? a.from, a.recipient ?? a.to, a.amount, symbol);
    if (event.type === 'wasm-mint')
      add(token!.address, a.recipient ?? a.to, a.amount, symbol, 'mint');
    if (event.type === 'wasm-burn')
      add(a.sender ?? a.from, token!.address, a.amount, symbol, 'burn');
  }
  return rows;
}

const kinds: Record<string, string> = {
  ExecDefn: 'execute',
  InstantiateDefn: 'instantiate',
  QueryDefn: 'query',
  ReplyDefn: 'reply',
  InlineReply: 'reply',
  MigrateDefn: 'migrate',
  execute: 'execute',
  instantiate: 'instantiate',
  query: 'query',
  reply: 'reply',
  rollback: 'rollback',
  migrate: 'migrate',
};
export function sequence(tx: Transaction) {
  const stack: string[] = [];
  const rows: {
    depth: number;
    from: string;
    to: string;
    kind: string;
    handler: string;
    error?: string;
  }[] = [];
  for (const step of tx.trace) {
    const kind = kinds[step.kind];
    if (!kind) continue;
    const { address: to, depth, handler, error } = step;
    const from =
      kind === 'reply'
        ? (stack[depth] ?? 'host')
        : kind === 'rollback'
          ? 'host'
          : (stack[depth - 1] ?? tx.sender);
    rows.push({ depth, from, to, kind, handler, error });
    stack[depth] = to;
    stack.length = depth + 1;
  }
  if (!rows.length)
    rows.push({
      depth: 0,
      from: tx.sender,
      to: tx.address,
      kind: tx.kind,
      handler: tx.kind,
      error: tx.error,
    });
  for (const event of tx.events)
    if (event.type === 'transfer' && tx.kind !== 'send') {
      const a = Object.fromEntries(event.attributes.map((p) => [p.key, p.value]));
      rows.push({ depth: 1, kind: 'send', from: a.sender, to: a.recipient, handler: a.amount });
    }
  return rows;
}

export function storage(frame: Frame, previous?: Frame) {
  return frame.contracts.flatMap((c) => {
    const before = previous?.contracts.find((p) => p.address === c.address)?.state ?? {};
    return [...new Set([...Object.keys(c.state), ...Object.keys(before)])].map((key) => {
      const old = JSON.stringify(before[key]),
        value = JSON.stringify(c.state[key]);
      return {
        address: c.address,
        key,
        old,
        value,
        change:
          old === value
            ? 'unchanged'
            : value === undefined
              ? 'removed'
              : old === undefined
                ? 'added'
                : 'updated',
      };
    });
  });
}
