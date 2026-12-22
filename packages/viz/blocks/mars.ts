import type { Bundle, Engine } from '../index';
import { balance, checked, choose, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  coin,
  contract,
  conveyor,
  dim,
  gate,
  ink,
  label,
  lattice,
  layers,
  line,
  meter,
  paper,
  path,
  place,
  project,
  repeat,
  shipment,
  slab,
  stack,
  tile,
  tray,
  wire,
  type Point,
} from './grid';

const first = range('First loan', 1000, 7000, 6000, 500);
const extra = range('Second loan', 100, 3000, 1100, 100);
const time = range('Months elapsed', 0, 12, 6);
const payment = range('Bob sends', 1, 7000, 6500);
const prices = ['6', '7', '7.5', '7.6', '8', '10'];

export function redBank(chain: Engine, bundle: Bundle) {
  const start = setup(chain, bundle, 12);
  const steps = bundle.scenario.steps;
  const position = () => query(chain, 'contract2', { user_position: { user: 'contract3' } });
  const shares = (user: string) => query(chain, 'contract2', { user_collateral: { user, denom: 'uosmo' } });
  const account = () => query(chain, 'contract3', { positions: { account_id: '1' } });
  const wallet = (denom: string) => balance(chain, 'bob', denom);
  function open(amount: number) {
    chain.restore(start);
    const msg = structuredClone(steps[12].msg) as {
      update_credit_account: { actions: [{ borrow: { amount: string } }] };
    };
    msg.update_credit_account.actions[0].borrow.amount = String(amount);
    chain.advanceBlock();
    const tx = checked(chain.execute('alice', 'contract3', msg, []));
    const state = position();
    return {
      price: String(query(chain, 'contract1', { price: { denom: 'uosmo' } }).price),
      principal: String(state.total_collateralized_debt),
      collateral: String(shares('contract3').amount),
      value: String(state.total_enabled_collateral),
      limit: String(state.weighted_max_ltv_collateral),
      threshold: String(state.weighted_liquidation_threshold_collateral),
      cash: balance(chain, 'alice', 'uusdc'),
      at: tx.block.time,
    };
  }
  function borrow(amount: number) {
    const initial = open(first.value);
    const msg = structuredClone(steps[13].msg) as {
      update_credit_account: { actions: [{ borrow: { amount: string } }] };
    };
    msg.update_credit_account.actions[0].borrow.amount = String(amount);
    const tx = chain.execute('alice', 'contract3', msg, []);
    const check = tx.trace.findLast((s) => s.handler === 'borrow' && s.locals.h)?.locals;
    if (!check || (!tx.ok && tx.error !== 'Borrow exceeds maximum loan to value'))
      throw Error(tx.error ?? 'Missing loan check');
    const saved = account();
    return {
      ...initial,
      ok: tx.ok,
      request: String(check.amount),
      attempt: String(check.h.debt),
      debt: String(saved.debts[0].amount),
      credited: String(saved.deposits[0]?.amount ?? '0'),
      bank: balance(chain, 'contract2', 'uusdc'),
    };
  }
  function liquidate(price: string, seconds: number, sent: number, withdraw: boolean) {
    const initial = open(first.value);
    chain.advanceBlock(seconds);
    const update = checked(
      chain.execute(
        'owner',
        'contract1',
        { set_price_source: { denom: 'uosmo', price_source: { fixed: { price } } } },
        [],
      ),
    );
    const p = position(),
      before = wallet('uusdc');
    const tx = chain.execute('bob', 'contract2', steps[15].msg!, [
      { denom: 'uusdc', amount: String(sent) },
    ]);
    if (!tx.ok && !['Cannot liquidate healthy position', 'Liquidation below one unit'].includes(tx.error!))
      throw Error(tx.error);
    const event = tx.events
      .map((e) => Object.fromEntries(e.attributes.map((a) => [a.key, a.value])))
      .find((a) => a.action === 'liquidate');
    if (tx.ok && !event) throw Error('Missing liquidation receipt');
    const refund =
      tx.events
        .find((e) => e.type === 'transfer')
        ?.attributes.find((a) => a.key === 'amount')
        ?.value.replace(/uusdc$/, '') ?? '0';
    const claim = shares('bob');
    const after = position();
    if (tx.ok && withdraw) checked(chain.execute('bob', 'contract2', steps[16].msg!, []));
    return {
      initial,
      seconds: update.block.time - initial.at,
      price,
      ok: tx.ok,
      error: tx.error,
      value: String(p.total_enabled_collateral),
      threshold: String(p.weighted_liquidation_threshold_collateral),
      debt: String(p.total_collateralized_debt),
      factor: String(p.health_status.borrowing.liq_threshold_hf),
      paid: event?.debt_amount ?? '0',
      seized: event?.collateral_amount ?? '0',
      sent: tx.funds[0].amount,
      refund,
      before,
      wallet: wallet('uusdc'),
      fee: String(shares('collector').amount),
      claim: String(claim.amount),
      scaled: String(claim.amount_scaled),
      coins: wallet('uosmo'),
      remaining: String(shares('bob').amount_scaled),
      owed: String(after.total_collateralized_debt),
      backing: String(shares('contract3').amount),
    };
  }
  return { open, borrow, liquidate };
}

type Bank = ReturnType<typeof redBank>;
type Settlement = ReturnType<Bank['liquidate']>;
const pair = (x: number, y: number, name: string, value: string, color = accent) =>
  label(x, y, name, ink, 14) + label(x, y + 22, value, color, 16);
const rise = (height: number) => project(0, 0, height)[1];

function bankHouse() {
  const pillar = slab(10, 4, 17) + slab(7, 43, 21, 'white') + slab(10, 4, 64);
  const posts =
    repeat(4, (i) => place(...project(-30 + i * 20, 30), pillar)) +
    repeat(3, (i) => place(...project(30, -30 + i * 20), pillar));
  return (
    contract(72, 8) +
    slab(43, 51, 17, 'dark') +
    posts +
    slab(69, 4, 68) +
    slab(64, 7, 72, 'white') +
    slab(69, 3, 79) +
    slab(50, 4, 82) +
    slab(41, 4, 86) +
    tile(31, 90, accent) +
    slab(22, 6, 90, 'hot') +
    tile(12, 96, paper)
  );
}
function manager() {
  return (
    contract(38, 16) +
    slab(27, 33, 25) +
    slab(29, 4, 58, 'white') +
    repeat(3, (i) =>
      place(-13, 7 - 11 * i, path('M-9,-51l18,10v6l-18,-10Z', dim, paper) + path('M-3,-45l6,3', accent)),
    )
  );
}
function opening(r: ReturnType<Bank['open']>) {
  const alice: Point = [65, 253],
    credit: Point = [175, 190],
    bank: Point = [322, 182],
    cash: Point = [420, 249];
  const via: Point = [241, 152],
    bend: Point = [349, 290];
  const quote: Point = [435, 117];
  return (
    lattice(23, 75, 16, 26) +
    wire([quote, bank]) +
    conveyor(alice, credit, 14) +
    conveyor(credit, via, 12) +
    conveyor(via, bank, 12) +
    conveyor(credit, bend, 12) +
    conveyor(bend, cash, 12) +
    place(...bend, slab(11, 4) + tile(5, 4, accent)) +
    place(...via, slab(14, 3) + tile(6, 3, accent)) +
    place(...quote, contract(19, 10) + slab(9, 17, 19, 'white') + tile(6, 36, accent)) +
    place(...credit, manager()) +
    place(...bank, bankHouse()) +
    place(...alice, tray(32) + place(0, -5, stack(20, 31, 'white', 10))) +
    place(...cash, tray(33) + place(0, -5, layers(21, Number(r.cash) / 120, 'hot', 7))) +
    pair(73, 321, 'Alice lends', fmt(r.collateral) + ' uosmo', ink) +
    label(144, 64, 'Credit Manager', ink, 14) +
    label(322, 28, 'Red Bank', ink, 16) +
    label(435, 33, 'Oracle', dim, 14) +
    label(435, 54, r.price, accent, 15) +
    pair(406, 321, 'Alice gets', fmt(r.cash) + ' uusdc') +
    pair(240, 321, 'Loan limit', fmt(r.limit), ink) +
    shipment([alice, credit, via, bank], 0, 0.55, coin(12, 'white')) +
    shipment([bank, via, credit, bend, cash], 0.55, 1)
  );
}

function borrowing(r: ReturnType<Bank['borrow']>) {
  const scale = 132 / (Number(r.principal) + extra.max);
  const base = Number(r.principal) * scale,
    next = Number(r.request) * scale;
  const mark = 224 + rise(Number(r.limit) * scale);
  const from: Point = [102, 229],
    to: Point = [378, 229],
    check: Point = [240, 229];
  const debt = (add: boolean) =>
    tray(53) +
    place(
      0,
      -5,
      stack(42, base, 'white', 14) + place(0, rise(base), layers(42, add ? next : 0, 'hot', 14)),
    );
  return (
    lattice(26, 149, 15, 13) +
    place(37, 224, meter(157, 10, -1)) +
    place(443, 224, meter(157, 10)) +
    path(`M37,${mark}H443`, dim, 'none', 'stroke-dasharray="3 4"') +
    label(240, mark - 12, 'Limit ' + fmt(r.limit), ink, 15) +
    wire([from, to]) +
    place(...check, gate(r.ok, !r.ok)) +
    place(...from, debt(true)) +
    place(...to, debt(r.ok)) +
    label(240, 35, 'Request +' + fmt(r.request) + ' uusdc', accent, 16) +
    pair(102, 285, 'Proposed debt', fmt(r.attempt)) +
    pair(378, 285, 'Actual debt', fmt(r.debt), ink) +
    label(240, 268, r.ok ? 'Approved' : 'Refused', accent, 16) +
    shipment(
      r.ok
        ? [[157, 229], check, [323, 229]]
        : [
            [157, 229],
            [210, 229],
            [157, 229],
          ],
      0,
      1,
      slab(14, 6, 0, 'hot'),
    )
  );
}
function health(r: Settlement) {
  const debt = Number(r.debt),
    limit = Number(r.threshold),
    scale = 129 / Number(r.initial.threshold);
  const a = debt * scale,
    b = limit * scale;
  const left: Point = [83, 223],
    right: Point = [397, 223],
    check: Point = [240, 223];
  const column = (h: number, hot: boolean) =>
    contract(46, 13) + place(0, rise(22), layers(36, h, hot ? 'hot' : 'white', 12));
  const y = (h: number) => 223 + rise(22 + h);
  return (
    lattice(32, 111, 15, 16) +
    wire([left, check, right]) +
    place(...left, column(a, true)) +
    place(...right, column(b, false)) +
    line(
      [
        [119, y(a)],
        [361, y(b)],
      ],
      ink,
      'none',
      'stroke-width="2"',
    ) +
    place(119, y(a), slab(6, 4, 0, 'hot')) +
    place(361, y(b), slab(6, 4, 0, 'white')) +
    place(...check, gate(r.ok, !r.ok)) +
    pair(83, 278, 'Debt', fmt(r.debt)) +
    pair(397, 278, 'Threshold', fmt(r.threshold), ink) +
    pair(240, 28, 'Health factor', Number(r.factor).toFixed(4)) +
    label(240, 274, r.ok ? 'Sale allowed' : 'Sale blocked', accent, 16) +
    label(240, 337, 'Price ' + r.price + ' uusdc per uosmo', dim, 14) +
    shipment(
      r.ok
        ? [[240, 149], check, [240, 255]]
        : [
            [240, 149],
            [240, 180],
            [240, 149],
          ],
      0,
      1,
      slab(12, 5, 0, 'white'),
    )
  );
}
function refund(r: Settlement) {
  const bob: Point = [67, 137],
    bank: Point = [237, 218],
    shares: Point = [406, 137],
    wallet: Point = [406, 276];
  const via: Point = [67, 261];
  const units = Number(r.claim);
  return (
    lattice(25, 90, 16, 23) +
    conveyor(bob, bank, 14) +
    conveyor(bank, via, 10) +
    conveyor(via, bob, 10) +
    wire([bank, shares]) +
    conveyor(shares, wallet, 12) +
    place(...bob, tray(38) + place(0, -5, layers(25, Number(r.sent) / 155, 'hot', 8))) +
    place(...bank, contract(44, 14) + place(0, -27, gate(r.ok, !r.ok))) +
    place(...via, tray(28) + place(0, -5, layers(18, Number(r.refund) / 53, 'hot', 9))) +
    place(
      ...shares,
      tray(37) +
        repeat(Math.ceil(units / 160), (i) =>
          slab(24, 5 * Math.min(1, units / 160 - i), 5 + i * 7, 'white'),
        ),
    ) +
    place(...wallet, tray(36) + place(0, -5, layers(24, r.coins / 15, 'white', 8))) +
    pair(67, 24, 'Bob sends', fmt(r.sent)) +
    pair(237, 67, 'Bank accepts', fmt(r.paid)) +
    pair(406, 24, 'Share value', fmt(r.claim), ink) +
    pair(67, 312, 'Refund', fmt(r.refund)) +
    pair(405, 321, 'Withdrawn', fmt(r.coins) + ' uosmo', ink) +
    pair(237, 280, 'Debt left', fmt(r.owed) + ' uusdc') +
    (r.ok
      ? shipment([bob, bank], 0, 0.32) +
        (Number(r.refund) ? shipment([bank, via, bob], 0.32, 0.88) : '') +
        shipment([bank, shares], 0.32, 0.68, slab(13, 5, 0, 'white')) +
        shipment([shares, wallet], 0.68, 1, coin(11, 'white'))
      : shipment([bob, [196, 184], bob]))
  );
}

export function mars(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const bank = redBank(chain, bundle);
  const overview = 'Mars credit account',
    limit = 'Borrowing limit',
    threshold = 'Liquidation threshold',
    repayment = 'Partial repayment and refund';
  const halfYear = bundle.scenario.steps[14].seconds!;
  const defaults = bundle.scenario.parameters!;
  return {
    'mars-bank': {
      title: overview,
      controls: { principal: first },
      run({ principal }) {
        const r = bank.open(principal);
        return picture(
          overview,
          363,
          `Alice lends ${fmt(r.collateral)} uosmo through the Credit Manager. Red Bank values the deposit at ${fmt(r.value)} uusdc and lends her ${fmt(r.cash)} uusdc.`,
          opening(r),
          [
            ['Collateral (uosmo)', fmt(r.collateral)],
            ['Price (uusdc)', r.price],
            ['Collateral value (uusdc)', fmt(r.value)],
            ['Loan limit (uusdc)', fmt(r.limit)],
            ['Debt (uusdc)', fmt(r.principal)],
            ['Alice’s wallet (uusdc)', fmt(r.cash)],
          ],
        );
      },
    },
    'mars-borrow': {
      title: limit,
      controls: { additional: extra },
      run({ additional }) {
        const r = bank.borrow(additional);
        return picture(
          limit,
          330,
          `The second loan would bring Alice’s debt to ${fmt(r.attempt)} uusdc. ${r.ok ? 'The Credit Manager receives ' + fmt(r.credited) + ' uusdc.' : 'Red Bank rejects the request. Alice still owes ' + fmt(r.debt) + ' uusdc.'}`,
          borrowing(r),
          [
            ['First loan', fmt(r.principal)],
            ['Second request', fmt(r.request)],
            ['Proposed debt', fmt(r.attempt)],
            ['Limit', fmt(r.limit)],
            ['Debt after request', fmt(r.debt)],
            ['Credit Manager balance', fmt(r.credited)],
            ['Alice’s wallet', fmt(r.cash)],
            ['Red Bank balance', fmt(r.bank)],
          ],
          ['Account', 'uusdc'],
        );
      },
    },
    'mars-health': {
      title: threshold,
      controls: {
        months: time,
        oracle: choose('Price in uusdc', prices, prices.indexOf(String(defaults.price.value))),
      },
      run({ months, oracle }) {
        const r = bank.liquidate(prices[oracle], (months * halfYear) / 6, defaults.payment.value, false);
        return picture(
          threshold,
          358,
          `After ${months} ${months === 1 ? 'month' : 'months'}, Alice owes ${fmt(r.debt)} uusdc. The threshold is ${fmt(r.threshold)} uusdc. Red Bank ${r.ok ? 'allows' : 'rejects'} Bob’s liquidation payment.`,
          health(r),
          [
            ['Elapsed seconds', fmt(r.seconds)],
            ['Price per uosmo', r.price],
            ['Collateral value (uusdc)', fmt(r.value)],
            ['Original loan (uusdc)', fmt(r.initial.principal)],
            ['Current debt (uusdc)', fmt(r.debt)],
            ['Threshold (uusdc)', fmt(r.threshold)],
            ['Health factor', r.factor],
            ['Liquidation', r.ok ? 'Allowed' : 'Blocked'],
          ],
        );
      },
    },
    'mars-refund': {
      title: repayment,
      controls: { payment },
      run({ payment }) {
        const r = bank.liquidate(String(defaults.price.value), halfYear, payment, true);
        return picture(
          repayment,
          363,
          r.ok
            ? `Red Bank applies ${fmt(r.paid)} uusdc to Alice’s loan and refunds ${fmt(r.refund)} uusdc. Bob redeems his shares for ${fmt(r.coins)} uosmo. The collector gets shares worth ${fmt(r.fee)} uosmo.`
            : 'The sale would yield less than one unit of collateral. The transaction rolls back and Bob keeps his payment.',
          refund(r),
          [
            ['Bob sends (uusdc)', fmt(r.sent)],
            ['Applied (uusdc)', fmt(r.paid)],
            ['Refund (uusdc)', fmt(r.refund)],
            ['Bob keeps (uusdc)', fmt(r.wallet)],
            ['Alice owes (uusdc)', fmt(r.owed)],
            ['Collateral sold (uosmo)', fmt(r.seized)],
            ['Collateral left (uosmo)', fmt(r.backing)],
            ['Collector (uosmo)', fmt(r.fee)],
            ['Bob’s shares', fmt(r.scaled)],
            ['Share value (uosmo)', fmt(r.claim)],
            ['Bob withdraws (uosmo)', fmt(r.coins)],
            ['Shares after withdrawal', fmt(r.remaining)],
          ],
        );
      },
    },
  };
}
