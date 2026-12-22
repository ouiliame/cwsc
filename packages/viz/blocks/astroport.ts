import { Recorder, type Bundle, type Engine } from '../index';
import type { Block, Result, Transaction } from '../../engine/api';

export const settings = {
  machine: { payment: [1000, 100000, 1000, 10000] },
  reserves: { order: [0, 1000000, 10000, 400000] },
  curves: { size: [0, 1000000, 10000, 600000], amp: [1, 200, 1, 20] },
  route: { minimum: [0, 100000, 1, 0], step: [0, 6, 1, 0] },
  shares: { deposit: [100000, 1000000, 50000, 500000], trades: [0, 8, 1, 3], blocks: [0, 40, 1, 12] },
} as const;
export type Diagram = keyof typeof settings;
export type Inputs = Record<string, number>;
export function readInputs(id: Diagram, params: URLSearchParams, defaults: Inputs = {}) {
  const values: Inputs = {};
  for (const [name, [min, max, step, initial]] of Object.entries(settings[id])) {
    const str = params.get(name);
    const n = Number(str);
    values[name] =
      str && Number.isSafeInteger(n) && n >= min && n <= max && (n - min) % step === 0
        ? n
        : (defaults[name] ?? initial);
  }
  return values;
}

const asset = (denom: string, amount: string) => ({ info: { native_token: { denom } }, amount });
const coin = (denom: string, amount: string) => ({ denom, amount });
function checked<T extends Result>(tx: T) {
  if (!tx.ok) throw Error(tx.error);
  return tx;
}
function query(chain: Engine, target: string, msg: object) {
  return checked(chain.query(target, msg)).data;
}
function reserves(chain: Engine) {
  const { assets, total_share } = query(chain, 'contract1', { pool: {} });
  return { a: String(assets[0].amount), b: String(assets[1].amount), supply: String(total_share) };
}
function swap(chain: Engine, denom: string, amount: string) {
  return chain.execute(
    'carol',
    'contract1',
    {
      swap: { offer_asset: asset(denom, amount), max_spread: '0.5' },
    },
    [coin(denom, amount)],
  );
}

// Failed transactions discard their events. Only the trace can describe what
// happened inside the transaction before the router rejected the payment.
function attempts(tx: Transaction) {
  return tx.trace
    .flatMap((s) => s.events)
    .map((e) => Object.fromEntries(e.attributes.map((a) => [a.key, a.value])))
    .filter((e) => e.action === 'swap');
}

export function router(chain: Engine, bundle: Bundle) {
  const scenario = structuredClone(bundle.scenario);
  scenario.metrics = {
    ...scenario.metrics,
    'Carol (uaaa)': { address: 'carol', denom: 'uaaa' },
    'Router (ubbb)': { address: 'contract5', denom: 'ubbb' },
  };
  const recorder = new Recorder(chain, { ...bundle, scenario });
  return (offer: number, minimum: number) => {
    const frames = recorder.run({ offer, minimum }).frames;
    const { tx, values } = frames.at(-1)!;
    const [first, second] = attempts(tx);
    const reply = tx.trace.findLast((s) => s.handler === 'settle' && s.locals.amount)?.locals;
    if (
      !reply ||
      !first ||
      !second ||
      second.offer_amount !== first.return_amount ||
      reply.amount !== second.return_amount ||
      (!tx.ok && !tx.error?.startsWith('Minimum receive'))
    )
      throw Error(tx.error ?? 'Incomplete swap trace');
    return {
      kind: 'route' as const,
      ok: tx.ok,
      error: tx.error,
      before: frames.at(-2)!.values,
      after: values,
      sent: first.offer_amount,
      bridge: second.offer_amount,
      payout: second.return_amount,
      received: String(reply.after),
      minimum: String(reply.minimum),
    };
  };
}

// The port exposes the two reserves and the net payout. Express those pairs
// in B per A with the engine's decimal type, preserving its exact string.
const meter = `contract Price {
  #instantiate() {}
  query #rate(b: U128, a: U128) -> Dec { return Dec.ratio!(b, a); }
}`;
export function pools(chain: Engine, bundle: Bundle) {
  const { scenario, sources } = bundle;
  const seed = new Recorder(chain, {
    sources,
    scenario: { ...scenario, metrics: {}, steps: scenario.steps.slice(0, 1) },
  });
  checked(seed.run().frames[0].tx);
  chain.account('carol', [coin('uaaa', String(settings.reserves.order[1]))]);
  const priceCode = chain.storeCode(meter);
  const start = chain.snapshot();
  const rate = (address: string, b: string, a: string) =>
    a === '0' ? null : String(query(chain, address, { rate: { a, b } }));
  const curves = new Map<number, string[]>();
  const samples = Array.from({ length: 25 }, (_, i) =>
    String(Math.round((settings.curves.size[1] * i) / 24)),
  );

  function run(amount: string, amp = 0, plot = false) {
    chain.restore(start);
    const create = structuredClone(scenario.steps[1].msg) as {
      create_pair: { pair_type: object; init_params?: string };
    };
    if (amp) {
      create.create_pair.pair_type = { stable: {} };
      create.create_pair.init_params = btoa(JSON.stringify({ amp }));
    }
    checked(chain.execute('alice', 'contract0', create, []));
    const deposit = scenario.steps[2];
    checked(chain.execute('alice', 'contract1', deposit.msg!, deposit.funds!));
    const price = checked(chain.instantiate('alice', priceCode, {}, { funds: [] })).address;
    const before = reserves(chain);
    const fees = query(chain, 'contract0', { fee_info: { pair_type: create.create_pair.pair_type } });
    const feeRate = rate(price, String(fees.total_fee_bps), '10000')!;
    function quote(n: string) {
      return query(chain, 'contract1', { simulation: { offer_asset: asset('uaaa', n) } });
    }
    if (plot && !curves.has(amp))
      curves.set(
        amp,
        samples.map((n) => String(quote(n).return_amount)),
      );
    const q = quote(amount);
    const tx = amount === '0' ? null : swap(chain, 'uaaa', amount);
    const after = reserves(chain);
    const event = tx?.ok ? attempts(tx)[0] : null;
    if (
      tx?.ok &&
      (event?.return_amount !== q.return_amount || event?.commission_amount !== q.commission_amount)
    )
      throw Error('Quote and settlement disagree');
    return {
      before,
      after,
      offer: amount,
      output: String(q.return_amount),
      fee: String(q.commission_amount),
      feeRate,
      error: tx?.error,
      spot: rate(price, before.b, before.a),
      paid: tx?.ok ? rate(price, q.return_amount, amount) : null,
      next: rate(price, after.b, after.a),
      samples: plot ? samples : [],
      curve: plot ? curves.get(amp)! : [],
    };
  }
  return run;
}

export function liquidity(chain: Engine, bundle: Bundle) {
  const { scenario, sources } = bundle;
  const setup = new Recorder(chain, {
    sources,
    scenario: { ...scenario, metrics: {}, steps: scenario.steps.slice(0, 2) },
  });
  setup.run().frames.forEach((f) => checked(f.tx));
  chain.account('carol', [coin('uaaa', '1000000')]);
  const start = chain.snapshot();
  return ({ deposit, trades, blocks }: Inputs) => {
    chain.restore(start);
    const funds = ['uaaa', 'ubbb'].map((d) => coin(d, String(deposit)));
    const assets = funds.map((c) => asset(c.denom, c.amount));
    checked(chain.execute('alice', 'contract1', { provide_liquidity: { assets } }, funds));
    const balance = (address: string) =>
      String(query(chain, 'contract2', { balance: { address } }).balance);
    const minted = balance('alice');
    const locked = balance('contract1');
    function redeem() {
      const [a, b] = query(chain, 'contract1', { share: { amount: minted } });
      return { a: String(a.amount), b: String(b.amount) };
    }
    const before = redeem();
    const pool = reserves(chain);
    for (const step of scenario.steps.slice(3, 6)) {
      checked(
        'code' in step
          ? chain.instantiate(step.sender, step.code, step.msg, { funds: step.funds ?? [] })
          : chain.execute(step.sender, step.address, step.msg!, []),
      );
    }
    const stake = structuredClone(scenario.steps[6].msg) as { send: { amount: string } };
    stake.send.amount = minted;
    checked(chain.execute('alice', 'contract2', stake, []));
    const position = { lp_token: 'contract2', user: 'alice' };
    const staked = String(query(chain, 'contract4', { deposit: position }));
    const rate = String(scenario.parameters!.rate.value);
    checked(chain.execute('alice', 'contract4', { set_tokens_per_second: { amount: rate } }, []));
    // Return exactly the B paid out. A pair of opposite swaps isolates the
    // change in the claim without introducing a second B deposit.
    for (let i = 0; i < trades; i++) {
      const [out] = attempts(checked(swap(chain, 'uaaa', '100000')));
      checked(swap(chain, 'ubbb', out.return_amount));
    }
    const after = redeem();
    const first = (chain as Engine & { block: Block }).block;
    let last = first;
    for (let i = 0; i < blocks; i++) last = chain.advanceBlock() as Block;
    const [reward] = query(chain, 'contract4', { pending_rewards: position });
    return {
      kind: 'shares' as const,
      pool,
      locked,
      minted,
      staked,
      before,
      after,
      first,
      last,
      rate,
      rewards: String(reward.amount),
      trades,
    };
  };
}

// Keep parsed programs and the common prefix of each experiment. A new
// request branches from its own snapshot, never another figure's last trade.
export function laboratory(newChain: () => Engine, route: Bundle, rewards: Bundle) {
  let pay: ReturnType<typeof router>, pair: ReturnType<typeof pools>, lp: ReturnType<typeof liquidity>;
  return (id: Diagram, p: Inputs) => {
    switch (id) {
      case 'machine':
      case 'route':
        pay ??= router(newChain(), route);
        return pay(p.payment ?? route.scenario.parameters!.offer.value, p.minimum ?? 0);
      case 'curves':
      case 'reserves': {
        pair ??= pools(newChain(), route);
        const xyk = pair(String(p.order ?? p.size), 0, id === 'curves');
        if (id === 'reserves') return { kind: id, xyk };
        return { kind: id, xyk, stable: pair(String(p.size), p.amp, true), amp: p.amp };
      }
      case 'shares':
        lp ??= liquidity(newChain(), rewards);
        return lp(p);
    }
  };
}
export type Reading = ReturnType<ReturnType<typeof laboratory>>;
