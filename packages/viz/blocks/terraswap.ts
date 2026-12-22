import { Recorder, type Bundle, type Engine } from '../index';
import { balance, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  beam,
  coin,
  contract,
  conveyor,
  dim,
  gate,
  ink,
  label,
  lattice,
  layers,
  path,
  place,
  project,
  repeat,
  rule,
  shipment,
  slab,
  tray,
  wire,
  type Point,
} from './grid';

function lock(reverse = false) {
  const wall = (y: number) => place(...project(0, y), beam(88, 6, 17, 8, 'white'));
  return (
    beam(94, 52, 8, 0, 'dark') +
    wall(-21) +
    beam(82, 35, 3, 9, reverse ? 'white' : 'hot') +
    repeat(3, (i) =>
      place(
        ...project((i - 1) * 34, 0),
        beam(6, 40, 22, 10, 'dark') + beam(7, 41, 3, 32, i === 1 ? 'hot' : 'steel'),
      ),
    ) +
    wall(21)
  );
}
function track(points: Point[]) {
  return points
    .slice(1)
    .map((p, i) => conveyor(points[i], p, 12))
    .join('');
}
const units = (d: string) => d.replace('uaaa', 'A').replace('ubbb', 'B').replace('uccc', 'C');
export function routeMarket(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const { scenario } = bundle;
  const recorder = new Recorder(chain, {
    ...bundle,
    scenario: {
      ...scenario,
      metrics: {
        ...scenario.metrics,
        'Carol (uaaa)': { address: 'carol', denom: 'uaaa' },
        'Router (ubbb)': { address: 'contract5', denom: 'ubbb' },
      },
    },
  });
  function run(offer: number, minimum: number) {
    const frames = recorder.run({ offer, minimum }).frames;
    const { tx, values: after } = frames.at(-1)!;
    const before = frames.at(-2)!.values;
    const [one, two] = tx.trace
      .flatMap((s) => s.events)
      .map((e) => Object.fromEntries(e.attributes.map((a) => [a.key, a.value])))
      .filter((e) => e.action === 'swap');
    const check = tx.trace.findLast(
      (s) => s.handler === 'assert_minimum_receive' && s.locals.received,
    )?.locals;
    if (
      !check ||
      !one ||
      !two ||
      two.offer_amount !== one.return_amount ||
      two.return_amount !== check.received ||
      (!tx.ok && !tx.error?.includes('minimum receive'))
    )
      throw Error(tx.error ?? 'Missing payout check');
    const a = fmt(one.offer_amount) + ' A',
      b = fmt(two.offer_amount) + ' B',
      c = fmt(check.received) + ' C';
    const rows = Object.keys(before).map((k) => [units(k), fmt(before[k]!), fmt(after[k]!)]);
    return { ok: tx.ok, check, rows, a, b, c, after, before };
  }
  const offer = scenario.parameters!.offer;
  const payment = run(offer.value, 0);
  const paid = Number(payment.check.received);
  const title = 'TerraSwap exchange route',
    limit = 'Minimum payout in C';
  return {
    'terra-locks': {
      title,
      controls: { offer: { ...offer, label: 'Carol sends', unit: 'A' } },
      run({ offer }) {
        const { a, b, c, check } = run(offer, 0);
        const start: Point = [49, 218],
          router: Point = [165, 151],
          first: Point = [299, 74],
          second: Point = [297, 227],
          end: Point = [432, 149];
        return picture(
          title,
          344,
          `Carol sends ${a} to the router. The first pool returns ${b} to the router. The second pool pays Bob ${c}.`,
          place(
            0,
            17,
            lattice(31, 57, 15, 25) +
              track([start, router, first]) +
              track([router, second, end]) +
              wire(
                [
                  [299, 75],
                  [165, 151],
                ],
                true,
              ) +
              place(...first, lock()) +
              place(
                ...router,
                contract(40, 17) + repeat(3, (i) => slab(25, 5, 27 + i * 8, i === 2 ? 'hot' : 'steel')),
              ) +
              place(...second, lock(true)) +
              place(...start, tray(27) + place(0, -5, coin(13))) +
              place(...end, tray(27) + place(0, -5, coin(13, 'white'))) +
              label(79, 49, 'A / B pool', ink, 15) +
              path('M138,44H213L236,57', dim) +
              label(167, 204, 'Router', ink, 15) +
              label(62, 264, 'Carol sends') +
              label(62, 288, a, accent, 16) +
              label(420, 77, 'Bob gets') +
              label(420, 101, c, accent, 16) +
              label(300, 298, 'B / C pool', ink, 15) +
              label(288, 141, b, accent, 16) +
              shipment([start, router, first], 0, 0.36) +
              shipment([first, router, second], 0.36, 0.76, coin(11, 'white')) +
              shipment([second, end], 0.76, 1),
          ),
          [
            ['Carol to router', a],
            ['Router to first pool', a],
            ['First pool to router', b],
            ['Router to second pool', b],
            ['Second pool to Bob', c],
            ['Bob’s new balance', fmt(check.current) + ' C'],
          ],
        );
      },
    },
    'terra-minimum': {
      title: limit,
      controls: { minimum: range('Minimum', paid - 10, paid + 10, paid, 1, 'C') },
      run({ minimum }) {
        const { ok, rows, a, b, c, check, after, before } = run(offer.value, minimum);
        const bob = 'Bob (uccc)';
        const pathIn: Point[] = [
          [48, 113],
          [176, 113],
          [304, 113],
          [428, 113],
        ];
        const verify: Point[] = [
          [428, 113],
          [456, 129],
          [456, 202],
          [368, 253],
        ];
        const result = ok ? 'Payment confirmed' : 'Both swaps reversed';
        return picture(
          limit,
          305,
          `Bob starts with ${fmt(before[bob]!)} C. His balance reaches ${fmt(check.current)} C, an increase of ${c}. ${ok ? 'He keeps the payment.' : 'The router rejects the payment and both pools recover their reserves.'}`,
          label(48, 34, 'Carol') +
            label(176, 34, 'A / B') +
            label(304, 34, 'B / C') +
            label(426, 34, 'Bob') +
            track(pathIn) +
            wire(verify, true) +
            place(48, 113, tray(26) + (ok ? '' : place(0, -5, coin(12)))) +
            place(176, 113, '<g transform="scale(.72)">' + lock() + '</g>') +
            place(304, 113, '<g transform="scale(.72)">' + lock(true) + '</g>') +
            place(368, 253, gate(ok, !ok)) +
            place(428, 113, tray(26) + (ok ? place(0, -5, coin(12)) : '')) +
            label(48, 171, a) +
            label(176, 171, b) +
            label(304, 171, c) +
            label(414, 171, fmt(after[bob]!) + ' C') +
            label(185, 209, 'Increase vs. minimum', dim) +
            label(185, 241, c + (ok ? ' ≥ ' : ' < ') + fmt(check.minimum_receive) + ' C', ink, 17) +
            label(185, 276, result, accent, 17) +
            shipment(pathIn, 0, 0.46) +
            shipment(verify, 0.46, ok ? 1 : 0.72, slab(10, 4, 0, 'hot')) +
            (ok ? '' : shipment([...pathIn].reverse(), 0.72, 1)),
          [
            ...rows,
            ['Attempted payout', '', c],
            ['Minimum', '', minimum + ' C'],
            ['Result', '', ok ? 'Committed' : 'Rolled back'],
          ],
          ['Balance', 'Before', 'After'],
        );
      },
    },
  };
}
export function deposits(chain: Engine, bundle: Bundle): Record<string, Panel> {
  setup(chain, bundle, 5);
  const a = 10000,
    max = 3 * a;
  const fund = (denom: string, amount: number) => ({ denom, amount: String(amount) });
  chain.account('bob', [fund('uaaa', a), fund('ubbb', max)]);
  const seed = chain.snapshot();
  const title = 'Unequal deposits and share issuance';
  return {
    'terra-deposit': {
      title,
      controls: {
        amount: range('B offered', a, max, 16000, 100),
        tolerance: range('Tolerance', 0, 100, 40, 1, '%'),
      },
      run({ amount, tolerance }) {
        chain.restore(seed);
        const funds = [fund('uaaa', a), fund('ubbb', amount)];
        const assets = funds.map(({ denom, amount }) => ({ info: { native_token: { denom } }, amount }));
        const before = balance(chain, 'contract1', 'ubbb');
        const tx = chain.execute(
          'bob',
          'contract1',
          { provide_liquidity: { assets, slippage_tolerance: String(tolerance / 100) } },
          funds,
        );
        if (!tx.ok && tx.error !== 'Max slippage assertion') throw Error(tx.error);
        const b = balance(chain, 'contract1', 'ubbb') - before;
        const refund = balance(chain, 'bob', 'ubbb') - (max - amount);
        const shares = query(chain, 'contract2', { balance: { address: 'bob' } }).balance;
        const partial = tx.trace.findLast(
          (s) => s.handler === 'provide_liquidity' && s.locals.refund,
        )?.locals;
        if (partial?.refund == null) throw Error('Missing liquidity calculation');
        const kept = a - balance(chain, 'bob', 'uaaa');
        const pile = (n: number, hot: boolean) =>
          tray(32) + place(0, -5, layers(24, (n / max) * 85, hot ? 'hot' : 'white', 12));
        const ok = tx.ok;
        return picture(
          title,
          306,
          ok
            ? `The pool takes ${fmt(kept)} A and ${fmt(b)} B, returns ${fmt(refund)} B and issues ${fmt(shares)} shares.`
            : `The refund exceeds Bob’s tolerance. He keeps all ${fmt(a)} A and ${fmt(amount)} B. The pool issues no shares.`,
          label(67, 31, 'Offer A') +
            label(176, 31, 'Offer B') +
            label(301, 31, 'Pool') +
            label(414, 31, ok ? 'Refund B' : 'Kept B') +
            conveyor([67, 183], [301, 183]) +
            conveyor([301, 183], [414, 183]) +
            place(67, 183, pile(a, false)) +
            place(176, 183, pile(amount, true)) +
            place(301, 183, gate(ok, !ok)) +
            place(414, 183, pile(refund, true)) +
            label(67, 233, fmt(a), ink, 15) +
            label(176, 233, fmt(amount), accent, 15) +
            label(301, 233, ok ? 'Accepted' : 'Rejected') +
            label(414, 233, fmt(refund), accent, 15) +
            label(240, 280, fmt(shares) + ' shares issued', ink, 16) +
            shipment([[67, 183], [301, 183], ok ? [301, 183] : [67, 183]], 0, 0.46, coin(11, 'white')) +
            shipment(
              [[176, 183], [301, 183], ok && refund ? [414, 183] : ok ? [301, 183] : [176, 183]],
              0.46,
              1,
            ),
          [
            ['A', a, kept],
            ['B', amount, b],
            ['Excess B', partial.refund, ''],
            ['Tolerance', tolerance + '%', ''],
            ['Bob keeps in B', '', refund],
            ['Shares issued', '', shares],
          ],
          ['Asset', 'Offered', 'Accepted'],
        );
      },
    },
  };
}

export function spread(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const seed = setup(chain, bundle, 3);
  const title = 'Swap spread limits';
  return {
    'terra-spread': {
      title,
      controls: { trade: { ...bundle.scenario.parameters!.offer, label: 'Bob offers', unit: 'A' } },
      run({ trade }) {
        // Both limits see the same initial reserves even if the strict order succeeds.
        const results = bundle.scenario.steps.slice(3).map((step) => {
          chain.restore(seed);
          const msg = structuredClone(step.msg) as {
            swap: { offer_asset: { amount: string }; max_spread: string };
          };
          msg.swap.offer_asset.amount = String(trade);
          const quote = query(chain, 'contract1', { simulation: { offer_asset: msg.swap.offer_asset } });
          const result = chain.execute(step.sender, 'contract1', msg, [
            { denom: 'uaaa', amount: String(trade) },
          ]);
          if (!result.ok && result.error !== 'Slippage') throw Error(result.error);
          const pool = query(chain, 'contract1', { pool: {} }).assets;
          return {
            quote,
            ok: result.ok,
            a: Number(pool[0].amount),
            b: Number(pool[1].amount),
            limit: Number(msg.swap.max_spread) * 100 + '%',
            wallet: balance(chain, 'bob', 'uaaa'),
            payment: balance(chain, 'bob', 'ubbb'),
          };
        });
        const scenes = results
          .map(({ ok, a, b, limit, payment }, i) => {
            const x = 120 + 240 * i;
            return (
              label(x, 32, limit + ' limit', ink, 16) +
              conveyor([x - 80, 175], [x + 80, 175]) +
              place(x - 80, 175, tray(22) + (ok ? '' : place(0, -5, coin(11)))) +
              place(x - 26, 175, gate(ok, !ok)) +
              place(
                x + 53,
                175,
                contract(41, 12) +
                  place(-15, -25, layers(13, a / 6500, 'hot', 10)) +
                  place(15, -25, layers(13, b / 6500, 'white', 10)),
              ) +
              label(x - 76, 119, 'Bob') +
              label(x + 55, 63, 'Pool') +
              label(x, 238, ok ? fmt(payment) + ' B paid' : 'Offer returned', ok ? ink : accent, 16) +
              label(x, 268, 'A ' + fmt(a) + ' · B ' + fmt(b), dim) +
              shipment(
                [
                  [x - 80, 175],
                  [x - 26, 175],
                  [ok ? x + 53 : x - 80, 175],
                ],
                0,
                ok ? 0.5 : 1,
              ) +
              (ok
                ? shipment(
                    [
                      [x + 53, 175],
                      [x - 80, 175],
                    ],
                    0.5,
                    1,
                    coin(10, 'white'),
                  )
                : '')
            );
          })
          .join('');
        return picture(
          title,
          296,
          `For ${fmt(trade)} A, the spread is ${fmt(results[0].quote.spread_amount)} B before fees. ` +
            results
              .map((r) =>
                r.ok
                  ? `At ${r.limit} he receives ${fmt(r.payment)} B.`
                  : `At ${r.limit} the pair rejects the swap.`,
              )
              .join(' '),
          path('M240,24V277', rule) + scenes,
          [
            ['Offered A', trade, trade],
            ['Bob’s A', ...results.map((r) => r.wallet)],
            ['Bob’s B', ...results.map((r) => r.payment)],
            ['Pool A', ...results.map((r) => r.a)],
            ['Pool B', ...results.map((r) => r.b)],
            ['Spread in B', ...results.map((r) => r.quote.spread_amount)],
            ['Quoted fee in B', ...results.map((r) => r.quote.commission_amount)],
            ['Result', ...results.map((r) => (r.ok ? 'Paid' : 'Rejected'))],
          ],
          ['Balance', ...results.map((r) => r.limit)],
        );
      },
    },
  };
}
