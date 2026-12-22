import { Chain, inspect } from '@cwscript/engine';
import type { Receipt as Call, Snapshot } from '../studio/types';
import type { Checks, Step } from '@cwscript/academy';

type Attempt = { source: string; companions: Record<string, string>; checks: Checks };
type Ledger = Record<string, unknown>;
export type Receipt = {
  passed: boolean;
  actual: string;
  expected: string;
  changes: { key: string; before: unknown; after: unknown }[];
  result?: Call;
};
export type Report = { receipts: Receipt[]; chain: Snapshot } | { error: string; line?: number; column?: number };

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && equal(value, (b as Ledger)[key]));
}

// Compare committed state, not attempted writes. Traces can include reversals,
// a failed submessage caught by a reply, and writes to more than one contract.
function snapshot(chain: Chain) {
  const values = new Map<string, unknown>();
  for (const { address, state } of chain.contracts) {
    for (const [key, value] of Object.entries(state)) values.set(address + '.' + key, value);
  }
  for (const { address, balances } of chain.accounts) {
    for (const { amount, denom } of balances) values.set(address + ' / ' + denom, amount);
  }
  return values;
}

function runStep(chain: Chain, ids: Map<string, number>, s: Step): Receipt {
  const changes: Receipt['changes'] = [];
  if ('balance' in s) {
    const amount = chain.balance(s.balance, s.denom);
    return { changes, passed: amount === s.expect.amount, actual: amount, expected: s.expect.amount };
  }

  const start = snapshot(chain);
  const result: Call = 'instantiate' in s
    ? chain.instantiate(s.sender, ids.get(s.instantiate)!, s.msg, { funds: s.funds ?? [] })
    : 'execute' in s
      ? chain.execute(s.sender, s.execute, s.msg, s.funds ?? [])
      : { ...chain.query(s.query, s.msg), msg: s.msg, kind: 'query', sender: '', funds: [] };

  const end = snapshot(chain);
  for (const key of new Set([...start.keys(), ...end.keys()])) {
    const absent = key.includes(' / ') ? '0' : null;
    const before = start.get(key) ?? absent, after = end.get(key) ?? absent;
    if (!equal(before, after)) changes.push({ key, before, after });
  }

  const { ok, data, address, events } = result;
  const error = result.error || 'Rejected';
  const report = (passed: boolean, actual: string, expected: string) =>
    ({ result, changes, passed, actual, expected });

  if ('instantiate' in s) {
    return report(ok && address === s.expect.address, ok ? address : error, s.expect.address);
  }
  if ('query' in s) {
    return report(ok && equal(data, s.expect.data), ok ? JSON.stringify(data) : error, JSON.stringify(s.expect.data));
  }
  if ('error' in s.expect) {
    return report(!ok && result.error === s.expect.error, ok ? 'Success' : error, s.expect.error);
  }
  const event = s.expect.event;
  if (!event) return report(ok, ok ? 'Success' : error, 'Success');
  const matching = events.filter(e => e.type === event.type);
  const passed = ok && matching.length === 1 && Object.entries(event.attributes).every(([k, v]) =>
    matching[0].attributes.some(a => a.key === k && a.value === v));
  const actual = matching.map(e => JSON.stringify(Object.fromEntries(e.attributes.map(a => [a.key, a.value]))));
  return report(passed, ok ? actual.join(', ') || 'Missing event' : error, JSON.stringify(event.attributes));
}

self.onmessage = ({ data: { source, companions, checks } }: MessageEvent<Attempt>) => {
  try {
    const chain = new Chain();
    for (const [address, coins] of Object.entries(checks.accounts ?? {})) chain.account(address, coins);
    const ids = new Map<string, number>();
    for (const [name, code] of Object.entries({ main: source, ...companions })) ids.set(name, chain.storeCode(code));
    const receipts = checks.steps.map(step => runStep(chain, ids, step));
    const cursor = chain.snapshot();
    const { accounts, contracts, transactions, block } = chain;
    const codes = chain.codes.map(c => ({ ...c, original: c.source, description: inspect(c.source) }));
    self.postMessage({ receipts, chain: {
      accounts, contracts, transactions, codes, block, log: chain.exportJSON(), cursor, end: cursor,
    } } satisfies Report);
  } catch (cause) {
    const e = cause as Error & { span?: { line: number; column: number } };
    self.postMessage({ error: e.message, line: e.span?.line, column: e.span?.column } satisfies Report);
  }
};
