import type { Diagram, Reading } from './astroport';
import {
  accent,
  coin,
  contract,
  corner,
  conveyor,
  dim,
  gate,
  ink,
  label,
  line,
  meter,
  project,
  paper,
  path,
  place,
  repeat,
  rule,
  sheet,
  slab,
  stack,
  tile,
  tray,
  wire,
  type Point,
} from './grid';

type Payment = Extract<Reading, { kind: 'route' }>;
type Pool = Extract<Reading, { kind: 'reserves' }>['xyk'];
type Shares = Extract<Reading, { kind: 'shares' }>;
export const count = (v: string | number) => BigInt(v).toLocaleString('en-US');
const rate = (v: string | null) => (v === null ? 'N/A' : Number(v).toFixed(4));
export const titles = {
  machine: 'Astroport swap route',
  reserves: 'Constant product reserves',
  curves: 'Swap quotes after fees',
  route: 'Minimum payment and rollback',
  shares: 'Liquidity shares and rewards',
};
export const stages = ['Message', 'Transfer', 'First swap', 'Second swap', 'Reply', 'Minimum', 'Result'];
export type Figure = {
  svg: string;
  description: string;
  rows: string[][];
  head: string[];
  stats: string[][];
};

function transport(points: Point[], body = coin(8)) {
  return `<g data-journey="${points.map((p) => p.join(',')).join(' ')}" opacity="0">${body}</g>`;
}
function belt(points: Point[], width = 10) {
  return points
    .slice(1)
    .map((p, i) => conveyor(points[i], p, width))
    .join('');
}
function factory() {
  return contract(27, 13) + slab(19, 4, 23) + slab(19, 4, 29) + slab(19, 4, 35) + tile(10, 39, accent);
}
function exchange() {
  return (
    contract(39, 13) + place(-14, -26, stack(12, 33, 'hot', 8)) + place(14, -26, stack(12, 24, 'white', 8))
  );
}
function switchboard(opening = false) {
  const edge = 22;
  const [x, y] = corner(-edge, 0, 24 + edge);
  const [, rise] = corner(0, edge, 0);
  return (
    contract(30, 15) +
    slab(edge, edge, 24, 'dark') +
    tile(13, 46, accent) +
    `<g transform="matrix(${edge} ${rise} 0 ${2 * rise} ${x} ${y})"><!--mark--></g>` +
    (opening ? `<g transform="matrix(${edge} ${-rise} 0 ${2 * rise} 0 ${y + rise})"><!--astroport--></g>` : '')
  );
}
function account(full: boolean) {
  return tray(25) + (full ? place(0, -5, coin(12)) : '');
}
function paperGrid() {
  // Registration dots share the plan of the three upper stations.
  const dots = repeat(19, (i) =>
    repeat(19, (j) => {
      const [x, y] = project((i - 9) * 16, (j - 9) * 16);
      return Math.abs(x) < 226 && Math.abs(y) < 94 ? 'M' + x + ',' + y + 'h1.3' : '';
    }),
  );
  return place(240, 159, path(dots, rule, 'none', 'opacity=".65"'));
}
function machine(r: Payment) {
  const carol: Point = [54, 231],
    router: Point = [240, 211],
    xyk: Point = [118, 141],
    stable: Point = [362, 141],
    bob: Point = [406, 231];
  const incoming: Point[] = [carol, [129, 275], router];
  const output: Point[] = [stable, [462, 199], bob];
  const route = [...incoming, xyk, router, ...output];
  const plans = wire([xyk, [240, 70], stable]) + wire([[240, 70], router]);
  const deck =
    paperGrid() + plans + belt(incoming) + belt([router, xyk], 12) + belt([router, stable]) + belt(output);
  const stations =
    place(240, 78, factory()) +
    place(...xyk, exchange()) +
    place(...stable, exchange()) +
    place(...router, switchboard(true)) +
    place(...carol, account(true)) +
    place(...bob, account(true));
  const labels =
    label(240, 17, 'Factory') +
    label(111, 31, 'Constant product') +
    label(369, 31, 'Stable pool') +
    label(111, 52, 'A → B', dim) +
    label(369, 52, 'B → C', dim) +
    label(240, 253, 'Router') +
    label(59, 286, 'Carol sends') +
    label(406, 286, 'Bob gets') +
    label(59, 308, count(r.sent) + ' A', accent, 15) +
    label(406, 308, count(r.payout) + ' C', accent, 15) +
    label(313, 229, count(r.bridge) + ' B', accent, 14);
  const turns =
    place(129, 275, tile(10, 0, dim, paper) + tile(4, 0, dim)) +
    place(462, 199, tile(10, 0, dim, paper) + tile(4, 0, dim));
  return deck + turns + stations + labels + transport(route, coin(11));
}

function column(x: number, y: number, size: number, h: number, hot: boolean, pitch: number) {
  const color = hot ? 'hot' : 'white';
  return place(
    x,
    y,
    tray(size + 8) +
      `<g transform="translate(0 -5)" data-column="${size},${h},${color},${pitch}">${stack(size, h, color, pitch)}</g>`,
  );
}
function reserves(r: Pool) {
  const unit = 68 / Number(r.before.a);
  const h = Number(r.after.a) * unit,
    k = Number(r.after.b) * unit;
  const left: Point = [146, 208],
    right: Point = [334, 208];
  const incoming: Point[] = [[30, 141], left],
    outgoing: Point[] = [right, [450, 141]];
  const bins = column(...left, 40, h, true, 10) + column(...right, 40, k, false, 10);
  const datum = 208 - 5 + project(0, 0, 68)[1];
  const guides =
    path('M82,' + datum + 'H398', dim, 'none', 'stroke-dasharray="3 4"') +
    place(87, 203, meter(158, 15.7, -1)) +
    place(393, 203, meter(158, 15.7)) +
    label(240, datum - 7, 'Before', dim) +
    label(240, datum + 16, count(r.before.a), dim);
  return (
    guides +
    belt(incoming, 14) +
    belt(outgoing, 14) +
    place(30, 141, account(false)) +
    place(450, 141, account(false)) +
    (r.offer === '0' ? '' : place(63, 154, coin(10)) + place(417, 154, coin(10, 'white'))) +
    bins +
    label(146, 257, 'A reserve') +
    label(334, 257, 'B reserve') +
    label(146, 280, count(r.after.a), accent, 17) +
    label(334, 280, count(r.after.b), ink, 17) +
    label(44, 83, 'A in', dim) +
    label(440, 83, 'B out', dim) +
    label(44, 104, count(r.offer), accent, 11) +
    label(440, 104, count(r.output)) +
    (r.offer === '0'
      ? ''
      : path('M225,196h30l-6,-6m6,6l-6,6', accent) +
        transport(incoming) +
        transport(outgoing, coin(8, 'white')))
  );
}
function chart(r: Pool, x: number, title: string) {
  const width = 175,
    height = 94,
    base = 274,
    limit = Number(r.samples.at(-1));
  const point = (a: string, b: string): Point => [
    x - width / 2 + (Number(a) / limit) * width,
    base - (Number(b) / limit) * height,
  ];
  const [cx, cy] = point(r.offer, r.output);
  const chart =
    line([point('0', String(limit)), point('0', '0'), point(String(limit), '0')], dim) +
    line([point('0', '0'), point(String(limit), String(limit))], dim, 'none', 'stroke-dasharray="3 4"') +
    line(
      r.samples.map((a, i) => point(a, r.curve[i])),
      accent,
      'none',
      'style="stroke-width:1.6"',
    ) +
    path(`M${cx},${base}V${cy}H${x - width / 2}`, dim, 'none', 'stroke-dasharray="2 3"') +
    place(cx, cy, path('M-3,-3h6v6h-6Z', paper, accent));
  const scale = 38 / Number(r.before.a);
  return (
    label(x, 23, title, ink, 14) +
    column(x - 37, 142, 21, Number(r.after.a) * scale, true, 7) +
    column(x + 37, 142, 21, Number(r.after.b) * scale, false, 7) +
    label(x - 37, 174, 'A', accent) +
    label(x + 37, 174, 'B') +
    chart +
    label(x - width / 2 - 12, 197, 'B', dim, 11) +
    label(x, 295, count(r.offer) + ' A in', dim) +
    label(x, 320, count(r.output) + ' B out', accent, 16) +
    label(
      x,
      343,
      'Fee ' + Number(r.feeRate).toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 }),
      dim,
    )
  );
}
function route(r: Payment, step: number) {
  const initial: Point = [45, 131],
    router: Point = [142, 187],
    first: Point = [239, 131],
    second: Point = [336, 187],
    bob: Point = [433, 131];
  const via: Point = [239, 243];
  const back: Point[] = [
    [336, 173],
    [239, 229],
    [142, 173],
  ];
  const check = step === 5,
    rolled = step === 6 && !r.ok;
  const through = step === 6 && r.ok;
  const focus = [initial, router, first, second, router, [239, 302] as Point, through ? bob : initial][
    step
  ];
  const stations =
    place(...initial, account(step === 0 || rolled)) +
    place(...router, switchboard()) +
    place(...first, exchange()) +
    place(...second, exchange()) +
    place(...bob, account(step >= 3 && !rolled));
  const active = place(
    ...focus,
    tile(focus === first || focus === second ? 51 : 42, 0, accent, 'var(--signal)'),
  );
  const names =
    label(45, 73, 'Carol') +
    label(130, 245, 'Router') +
    label(239, 34, 'A / B pool') +
    label(355, 245, 'B / C pool') +
    label(433, 73, 'Bob');
  const movement = [
    [initial, router],
    [initial, router, first],
    [first, router],
    [router, via, second, bob],
    back,
    [router, via],
    [],
  ][step] as Point[];
  const amount = count(r.payout) + ' C';
  const tracks = belt([initial, router, first]) + belt([router, via, second, bob]);
  const reply = wire(back, true);
  const returning = rolled
    ? transport([bob, second]) + transport([second, via, router]) + transport([first, router, initial])
    : '';
  return (
    paperGrid() +
    tracks +
    place(...via, tile(10, 0, dim, paper) + tile(4, 0, dim)) +
    reply +
    active +
    stations +
    names +
    place(239, 302, gate(through || (check && r.ok), (check || rolled) && !r.ok)) +
    label(49, 196, count(r.sent) + ' A', step < 1 || rolled ? accent : dim) +
    label(239, 191, step < 2 ? 'B' : count(r.bridge) + ' B', step === 2 ? accent : dim) +
    label(430, 196, step < 3 ? 'C' : amount, step >= 3 && !rolled ? accent : dim) +
    (rolled ? path('M199,186H279M390,191H470', accent) : '') +
    label(155, 305, 'Minimum', dim) +
    label(324, 305, count(r.minimum) + ' C', ink, 14) +
    label(
      239,
      345,
      step === 6
        ? rolled
          ? 'Both swaps reversed'
          : 'Payment confirmed'
        : check
          ? amount + (r.ok ? ' ≥ ' : ' < ') + count(r.minimum) + ' C'
          : stages[step],
      accent,
      16,
    ) +
    (rolled
      ? returning
      : movement.length
        ? transport(movement, step === 0 || step === 4 ? slab(11, 4, 0, 'white') : coin(10))
        : '')
  );
}
function shares(r: Shares) {
  const top: Point = [64, 107],
    bottom: Point = [64, 233],
    mint: Point = [173, 170],
    stake: Point = [282, 107],
    bank: Point = [391, 170];
  const deposit = Number(r.pool.a) / 20000;
  return (
    belt([top, mint, stake, bank]) +
    belt([bottom, mint]) +
    column(...top, 20, deposit, true, 10) +
    column(...bottom, 20, deposit, false, 10) +
    place(...mint, contract(33, 17) + slab(20, 6, 26) + slab(20, 6, 34, 'white')) +
    column(...stake, 24, Number(r.staked) / 20000, false, 8) +
    column(...bank, 27, Number(r.rewards) / 30, true, 9) +
    label(58, 148, count(r.pool.a) + ' A') +
    label(64, 270, count(r.pool.b) + ' B') +
    label(173, 212, 'Mint LP') +
    label(282, 157, 'LP staked') +
    label(282, 177, count(r.staked), accent, 15) +
    label(391, 208, 'Rewards') +
    label(391, 228, count(r.rewards), accent, 17) +
    place(
      265,
      257,
      path('M0,0H170', dim) +
        repeat(21, (i) => path('M' + 8.5 * i + ',-4v8', rule)) +
        path('M0,-3H' + (r.last.height - r.first.height) * 4.25 + 'v6H0Z', 'none', accent),
    ) +
    label(350, 281, 'Block ' + r.first.height + ' → ' + r.last.height, dim) +
    transport([top, mint]) +
    transport([bottom, mint], coin(8, 'white')) +
    transport([mint, stake], coin(8, 'white'))
  );
}
function poolRows(pool: Pool) {
  return [
    ['A reserve', count(pool.before.a), count(pool.after.a)],
    ['B reserve', count(pool.before.b), count(pool.after.b)],
    ['Spot price in B per A', pool.spot!, pool.next!],
    ['Order in A', '', count(pool.offer)],
    ['Payout in B', '', count(pool.output)],
    ['Price paid in B per A', '', pool.paid ?? 'No trade'],
    ['Fee in B', '', count(pool.fee)],
  ];
}
export function figure(id: Diagram, r: Reading, step = 0): Figure {
  const draw = (
    height: number,
    description: string,
    body: string,
    stats: string[][],
    head: string[],
    rows: string[][],
  ) => ({ svg: sheet(height, titles[id], description, body), description, stats, head, rows });
  const changes = ['Balance', 'Before', 'After'];
  switch (r.kind) {
    case 'route': {
      const a = count(r.sent) + ' A',
        b = count(r.bridge) + ' B',
        c = count(r.payout) + ' C';
      const summary = [
        'Carol asks the router to pay Bob in C. It records his balance of ' +
          count(r.before['Bob (uccc)']!) +
          ' C.',
        'Carol sends ' + a + ' with the message. The router forwards it to the first pool.',
        'The first pool pays the router ' + b + '.',
        'The router sends all ' + b + ' to the stable pool. It pays Bob ' + c + '.',
        'The chain calls the router back. Bob now holds ' + count(r.received) + ' C, up by ' + c + '.',
        c + (r.ok ? ' meets ' : ' falls short of ') + 'the minimum of ' + count(r.minimum) + ' C.',
        r.ok
          ? 'Bob keeps ' + c + '. The chain saves both swaps.'
          : 'The chain restores both pools. ' +
            c +
            ' fell short, so Carol keeps her ' +
            a +
            ' and Bob receives nothing.',
      ];
      const rows = Object.keys(r.before).map((key) => [
        key.replace('(uaaa)', 'A').replace('(ubbb)', 'B').replace('(uccc)', 'C'),
        count(r.before[key]!),
        count(r.after[key]!),
      ]);
      if (id === 'machine')
        return draw(
          326,
          'Carol sends ' +
            a +
            '. The router exchanges it for ' +
            b +
            ' and the stable pool pays Bob ' +
            c +
            '.',
          machine(r),
          [],
          ['Transfer', 'Amount'],
          [
            ['Carol to router', a],
            ['Router to first pool', a],
            ['First pool to router', b],
            ['Router to stable pool', b],
            ['Stable pool to Bob', c],
          ],
        );
      return draw(362, summary[step], route(r, step), [], changes, [
        ...rows,
        ['Minimum in C', '', count(r.minimum)],
        ['Attempted payment', '', c],
        ['Result', '', r.ok ? 'Committed' : 'Rolled back'],
      ]);
    }
    case 'reserves': {
      const p = r.xyk;
      if (p.error) throw Error(p.error);
      return draw(
        300,
        'The pool takes ' +
          count(p.offer) +
          ' A and releases ' +
          count(p.output) +
          ' B. The dashed line marks both starting balances.',
        reserves(p),
        [
          ['Before', rate(p.spot)],
          ['Paid', rate(p.paid)],
          ['After', rate(p.next)],
          ['Fee', count(p.fee) + ' B'],
        ],
        changes,
        poolRows(p),
      );
    }
    case 'curves': {
      const a = r.xyk,
        b = r.stable;
      if (a.error || b.error) throw Error(a.error || b.error);
      return draw(
        362,
        'For ' +
          count(a.offer) +
          ' A the constant product pool returns ' +
          count(a.output) +
          ' B. At amplification ' +
          r.amp +
          ' the stable pool returns ' +
          count(b.output) +
          ' B.',
        chart(a, 122, 'Constant product') + chart(b, 358, 'Stable · ' + r.amp) + path('M240,16V347', rule),
        [],
        ['A offered', 'Constant product B', 'Stable B'],
        [
          ['Order ' + count(a.offer), count(a.output), count(b.output)],
          ['Fee in B', count(a.fee), count(b.fee)],
          ['A left', count(a.after.a), count(b.after.a)],
          ['B left', count(a.after.b), count(b.after.b)],
          ...a.samples.map((q, i) => [count(q), count(a.curve[i]), count(b.curve[i])]),
        ],
      );
    }
    case 'shares': {
      const value = (p: Shares['before']) => count(p.a) + ' A + ' + count(p.b) + ' B';
      return draw(
        300,
        'Alice stakes ' +
          count(r.minted) +
          ' shares. They redeem for ' +
          value(r.after) +
          '. She can claim ' +
          count(r.rewards) +
          ' reward units.',
        shares(r),
        [
          ['Redeem at deposit', value(r.before)],
          ['Redeem after swaps', value(r.after)],
        ],
        ['Pool and incentives', 'Amount'],
        [
          ['Alice deposits', value(r.pool)],
          ['Total LP shares', count(r.pool.supply)],
          ['Locked by pool', count(r.locked)],
          ['Minted for Alice', count(r.minted)],
          ['Staked by Alice', count(r.staked)],
          ['Redeem at deposit', value(r.before)],
          ['Round trips', String(r.trades)],
          ['Redeem after swaps', value(r.after)],
          ['Block height', r.first.height + ' to ' + r.last.height],
          ['Seconds elapsed', String(r.last.time - r.first.time)],
          ['Reward units per second', r.rate],
          ['Pending rewards', count(r.rewards)],
        ],
      );
    }
  }
}
