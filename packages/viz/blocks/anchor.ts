import { Recorder, type Bundle, type Engine, type Controls } from '../index';
import type { Transaction } from '../../engine/api';
import { checked, fmt as count, range, picture, type Panel } from './experiment';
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
  rule,
  shipment,
  slab,
  stack,
  tile,
  tray,
  wire,
  type Point,
} from './grid';

// These loan increments keep accrued liabilities in whole uusd. Smaller
// steps can produce fractional interest before the overseer rounds the gap.
const loanSize = range('Bob’s loan', 100000, 600000, 500000, 100000);
const buffer = range('Reserve in uusd', 0, 40000, 20000, 500);
const depositSize = range('Alice’s deposit', 100000, 1000000, 1000000, 50000, 'uusd');
function event(tx: Transaction, action: string) {
  const attrs = checked(tx)
    .events.map((e) => Object.fromEntries(e.attributes.map((a) => [a.key, a.value])))
    .find((a) => a.action === action);
  if (!attrs) throw Error('Missing ' + action + ' event');
  return attrs;
}
function bidExperiment(chain: Engine, bundle: Bundle) {
  const recorder = new Recorder(chain, bundle);
  return (price: number) => {
    const { frames } = recorder.run({ price });
    const { tx, values: v } = frames.at(-1)!;
    const attempt = tx.trace.findLast((s) => s.handler === 'receive' && s.locals.cost)?.locals;
    if (!attempt || (!tx.ok && tx.error !== 'Insufficient bid balance'))
      throw Error(tx.error ?? 'Missing bid');
    return {
      ok: tx.ok,
      price: String(attempt.price.rate),
      cost: String(attempt.cost),
      bid: String(attempt.balance),
      value: String(attempt.value),
      discount: String(attempt.premium),
      feeRate: String(attempt.config.bid_fee),
      units: String(attempt.amount),
      paid: v['Market payment (uusd)']!,
      fee: v['Fee (uusd)']!,
      remaining: v['Remaining bid (uusd)']!,
      custody: v['Units in custody']!,
      received: v['Bidder’s units']!,
    };
  };
}
export function anchorMarket(chain: Engine, bundle: Bundle) {
  const { scenario, sources } = bundle;
  const steps = structuredClone(scenario.steps.slice(0, 15));
  steps[11].funds![0].amount = '$deposit:string';
  const seed = new Recorder(chain, { sources, scenario: { ...scenario, steps, metrics: {} } });
  const query = (address: string, msg: object) => checked(chain.query(address, msg)).data;
  const cash = (address: string) =>
    chain.accounts.find((a) => a.address === address)?.balances.find((c) => c.denom === 'uusd')?.amount ??
    '0';
  const settle = () => checked(chain.execute('alice', 'contract5', { execute_epoch_operations: {} }, []));
  const debt = () => String(query('contract3', { borrower_info: { borrower: 'bob' } }).loan_amount);
  const custody = () => String(query('contract7', { borrower: { address: 'bob' } }).balance);
  const limit = () => String(query('contract5', { borrow_limit: { borrower: 'bob' } }).borrow_limit);
  const token = (address: string) => String(query('contract0', { balance: { address } }).balance);
  const receipts = () => String(query('contract4', { balance: { address: 'alice' } }).balance);
  function begin(amount: number) {
    const { frames } = seed.run({ deposit: amount });
    for (const f of frames) checked(f.tx);
    chain.restore(frames.at(-1)!.tx.position);
    return event(frames[11].tx, 'deposit_stable');
  }
  function loan(amount: number) {
    return event(
      chain.execute('bob', 'contract3', { borrow_stable: { borrow_amount: String(amount) } }, []),
      'borrow_stable',
    ).borrow_amount;
  }
  function release(price: number, units: number) {
    begin(depositSize.value);
    const feed = () =>
      checked(
        chain.execute(
          'feeder',
          'contract2',
          { feed_price: { prices: [['contract0', String(price)]] } },
          [],
        ),
      );
    const unlock = () =>
      chain.execute(
        'bob',
        'contract5',
        { unlock_collateral: { collaterals: [['contract0', String(units)]] } },
        [],
      );
    // Measure the proposed limit on a debt-free branch. The real attempt
    // cannot expose that state once the overseer rejects the unlock.
    const start = chain.snapshot();
    feed();
    checked(unlock());
    const proposed = limit();
    chain.restore(start);
    loan(loanSize.value);
    chain.advanceBlock();
    feed();
    const before = custody(),
      initial = limit(),
      owed = debt();
    const tx = unlock();
    if (tx.ok)
      checked(chain.execute('bob', 'contract7', { withdraw_collateral: { amount: String(units) } }, []));
    else if (tx.error !== 'Unlock exceeds limit') throw Error(tx.error);
    return {
      price,
      units,
      proposed,
      initial,
      owed,
      before,
      ok: tx.ok,
      after: custody(),
      limit: limit(),
      wallet: token('bob'),
    };
  }
  function epoch({
    receipts: amount = depositSize.value,
    funding = buffer.value,
    loan: requested = loanSize.value,
  }: Controls) {
    const deposit = begin(amount);
    chain.advanceBlock();
    if (funding)
      checked(
        chain.execute('owner', 'contract5', { fund_reserve: {} }, [
          { amount: String(funding), denom: 'uusd' },
        ]),
      );
    chain.advanceBlock();
    settle();
    chain.advanceBlock();
    const borrowed = loan(requested);
    const held = custody();
    chain.advanceBlock();
    chain.advanceBlock();
    return { deposit: deposit.deposit_amount, minted: deposit.mint_amount, borrowed, held };
  }
  function interest(p: Controls) {
    const start = epoch(p);
    chain.advanceBlock();
    const liabilities = String(query('contract3', { state: {} }).total_liabilities);
    const before = cash('contract5');
    const tx = settle();
    const trace = tx.trace.findLast((s) => s.address === 'contract5' && s.locals.shortfall)?.locals;
    if (!trace) throw Error('Missing epoch shortfall');
    const sent = event(tx, 'epoch_operations').distributed_interest;
    const rate = event(tx, 'update_epoch_state').exchange_rate;
    const earned = String(BigInt(liabilities) - BigInt(start.borrowed));
    const short = String(trace.shortfall);
    const after = cash('contract5');
    return {
      ...start,
      before,
      after,
      earned,
      sent,
      rate,
      short,
      blocks: String(trace.blocks),
      target: String(BigInt(earned) + BigInt(short)),
      missing: String(BigInt(short) - BigInt(sent)),
      gain: String(BigInt(earned) + BigInt(sent)),
    };
  }
  function redeem(amount: number) {
    const start = epoch({ receipts: amount });
    const cmd = structuredClone(scenario.steps[22].msg) as { send: { amount: string } };
    cmd.send.amount = start.minted;
    function burn() {
      const tx = chain.execute('alice', 'contract4', cmd, []);
      const e = event(tx, 'redeem_stable');
      const exchange = tx.trace.findLast((s) => s.locals.payout)?.locals.rate;
      return {
        height: String(tx.block.height),
        rate: String(exchange),
        payout: e.redeem_amount,
        burned: e.burn_amount,
        left: receipts(),
        gain: String(BigInt(e.redeem_amount) - BigInt(start.deposit)),
      };
    }
    const point = chain.snapshot();
    const before = burn();
    chain.restore(point);
    chain.advanceBlock();
    settle();
    return { ...start, before, after: burn() };
  }
  return { interest, redeem, release };
}

type Market = ReturnType<typeof anchorMarket>;
type Epoch = ReturnType<Market['interest']>;
const rise = (height: number) => project(0, 0, height)[1];
const dashed = 'stroke-dasharray="4 3"';
const pair = (x: number, y: number, name: string, value: string, hot = true) =>
  label(x, y, name, ink, 14) + label(x, y + 21, value, hot ? accent : ink, 16);
// Clip the moving layers at the floor of each tank. The settled stack
// underneath remains the entire drawing in static HTML and SVG exports.
function tank(id: string, side: number, from: number, to: number) {
  const full = Math.max(from, to);
  if (!full) return layers(side, 0, 'hot', 10);
  const up = to > from;
  const floor = -rise(side / 2);
  const cap = rise(full) - floor;
  const clip = `<clipPath id="${id}"><path d="M-${side},0L0,${floor}L${side},0V${rise(full)}L0,${cap}L-${side},${rise(full)}Z"/></clipPath>`;
  // The worker's cargo origin sits eight units above a conveyor.
  const start: Point = [0, 8 - rise(full - from)],
    end: Point = [0, 8 - rise(full - to)];
  const flow = up ? [start, start, start, start, start, end] : [start, start, end];
  const moving = (up ? path('M-40,-210H40V0H-40Z', 'none', paper) : '') + stack(side, full, 'hot', 10);
  return (
    layers(side, to, 'hot', 10) +
    clip +
    `<g clip-path="url(#${id})">${shipment(flow, 0, up ? 1 : 0.68, moving)}</g>`
  );
}
function cage(id: string, side: number, height: number, level: number, previous: number) {
  const post = (x: number, y: number) => place(x, y, slab(4, height, 0) + slab(6, 3, height));
  return (
    post(0, rise(side / 2)) +
    tank(id, side - 4, previous, level) +
    post(-side, 0) +
    post(side, 0) +
    post(0, -rise(side / 2)) +
    tile(side, height + 3) +
    (previous > level ? `<g stroke-dasharray="3 3">${tile(side - 4, previous, ink)}</g>` : '')
  );
}
function tower(r: Epoch) {
  const truss = repeat(2, (i) => {
    const dx = i ? 37 : -37;
    return (
      line(
        [
          [0, 16],
          [dx, -72],
          [dx, -5],
          [0, -51],
          [0, 16],
        ],
        dim,
      ) + place(dx, 0, slab(6, 59, 4))
    );
  });
  return (
    contract(54, 16) +
    place(
      0,
      -29,
      slab(44, 4) +
        slab(14, 53, 4, 'dark') +
        slab(10, 49, 8, 'hot') +
        truss +
        place(0, -rise(19), slab(6, 59, 4)) +
        slab(46, 6, 63) +
        place(0, rise(69), cage('anchor-tower', 40, 48, Number(r.after) * 0.002, Number(r.before) * 0.002)),
    )
  );
}
function overview(r: Epoch) {
  const alice: Point = [59, 174],
    market: Point = [240, 278],
    bob: Point = [421, 174];
  const ticket: Point = [62, 281],
    lock: Point = [418, 281];
  return (
    lattice(22, 84, 16, 24) +
    conveyor(alice, market, 14) +
    conveyor(market, bob, 14) +
    conveyor(market, ticket) +
    wire([lock, market]) +
    wire([bob, lock]) +
    place(...market, tower(r)) +
    place(...alice, tray(31) + place(0, -5, coin(19))) +
    place(...ticket, tray(25) + repeat(3, (i) => slab(16, 4, 4 + i * 6, 'white'))) +
    place(...bob, tray(31) + place(0, -5, stack(18, Number(r.borrowed) / 20000, 'hot', 9))) +
    place(...lock, contract(26, 12) + place(0, -24, stack(16, 26, 'white', 8)) + tile(20, 48, accent)) +
    pair(240, 23, 'Yield reserve', count(r.before) + ' → ' + count(r.after)) +
    pair(80, 83, 'Alice deposits', count(r.deposit)) +
    pair(400, 83, 'Bob borrows', count(r.borrowed)) +
    pair(73, 327, 'aUST issued', count(r.minted), false) +
    pair(407, 327, 'Locked units', count(r.held), false) +
    label(240, 333, 'Market', ink, 15) +
    label(240, 355, '+' + count(r.gain) + ' uusd', accent, 16) +
    shipment([alice, market], 0, 0.27) +
    shipment([market, ticket], 0.27, 0.48, slab(13, 5, 0, 'white')) +
    shipment([market, bob], 0.48, 0.74) +
    shipment(
      [
        [240, 156],
        [240, 234],
      ],
      0.74,
      1,
    )
  );
}

function reserve(r: Epoch) {
  const reservoir: Point = [78, 218],
    inlet: Point = [211, 141],
    outlet: Point = [346, 218];
  const scale = 112 / Number(r.target);
  const interest = Number(r.earned) * scale,
    subsidy = Number(r.sent) * scale;
  const top = rise(112),
    level = rise(interest + subsidy);
  const topY = 213 + top,
    paidY = 213 + level;
  // A hollow section above the funded layers stays visible even at rest.
  const gap =
    Number(r.missing) > 0
      ? place(
          346,
          213,
          `<g ${dashed}>` +
            tile(40, 112, ink) +
            repeat(3, (i) => {
              const x = (i - 1) * 40,
                y = i === 1 ? -rise(20) : 0;
              return line(
                [
                  [x, top + y],
                  [x, level + y],
                ],
                ink,
              );
            }) +
            '</g>',
        ) +
        path(`M395,${topY}h7V${paidY}h-7`, accent, 'none', 'stroke-width="1.6"') +
        pair(438, (topY + paidY) / 2 - 5, 'Short', count(r.missing))
      : '';
  return (
    lattice(28, 102, 15, 18) +
    conveyor(reservoir, [212, 295], 13) +
    conveyor([212, 295], outlet, 13) +
    place(212, 295, slab(13, 4) + tile(7, 4, accent)) +
    wire([inlet, outlet]) +
    place(
      ...reservoir,
      contract(48, 12) +
        place(
          0,
          rise(21),
          cage('anchor-balance', 39, 92, Number(r.after) * 0.00225, Number(r.before) * 0.00225),
        ),
    ) +
    place(25, 194, meter(106, 10.6, -1)) +
    place(...inlet, tray(29) + place(0, -5, stack(22, interest, 'white', 11))) +
    place(
      ...outlet,
      tray(50) +
        place(
          0,
          -5,
          stack(40, interest, 'white', 10) +
            place(0, rise(interest), tank('anchor-subsidy', 40, 0, subsidy)),
        ),
    ) +
    gap +
    pair(78, 21, 'Reserve', count(r.before)) +
    pair(211, 55, 'Loan interest', count(r.earned), false) +
    pair(346, 21, 'Target', count(r.target), false) +
    pair(78, 273, 'Left', count(r.after)) +
    pair(346, 273, 'Total gain', count(r.gain)) +
    pair(212, 222, 'Reserve pays', count(r.sent)) +
    label(
      240,
      335,
      Number(r.missing) ? count(r.missing) + ' uusd below target' : 'Target met',
      accent,
      17,
    ) +
    shipment([inlet, outlet], 0, 0.34, slab(12, 6, 0, 'white')) +
    (subsidy ? shipment([reservoir, [212, 295], outlet], 0.34, 1) : '')
  );
}
function redemption(r: ReturnType<Market['redeem']>) {
  const mint: Point = [240, 168];
  return (
    lattice(30, 115, 15, 13) +
    label(240, 27, count(r.minted) + ' aUST', accent, 17) +
    label(240, 49, 'Same receipts', dim, 14) +
    [r.before, r.after]
      .map((b, i) => {
        const x = i ? 397 : 83;
        const account: Point = [x, 216];
        return (
          conveyor(mint, account, 12) +
          place(
            ...account,
            tray(41) + place(0, -5, layers(30, Number(b.gain) / 32, i ? 'hot' : 'white', 10)),
          ) +
          pair(x, 47, i ? 'After' : 'Before', 'Block ' + b.height, false) +
          pair(x, 269, 'Interest', '+' + count(b.gain), !!i) +
          shipment([mint, account], 0.4, 1, coin(10, i ? 'hot' : 'white'))
        );
      })
      .join('') +
    place(
      ...mint,
      contract(36, 16) + repeat(4, (i) => slab(23, 5, 26 + i * 7, 'white')) + tile(13, 52, accent),
    ) +
    label(240, 222, 'Burn aUST', ink, 14) +
    path('M28,309H452', rule) +
    label(240, 339, 'Payout in uusd', dim, 14) +
    label(83, 339, count(r.before.payout), ink, 16) +
    label(397, 339, count(r.after.payout), accent, 16) +
    shipment(
      [
        [240, 85],
        [240, 135],
      ],
      0,
      0.39,
      slab(16, 4, 0, 'white'),
    )
  );
}
function releaseView(r: ReturnType<Market['release']>) {
  const from: Point = [82, 179],
    to: Point = [398, 179],
    check: Point = [240, 179];
  return (
    lattice(35, 105, 15, 13) +
    conveyor(from, check, 14) +
    conveyor(check, to, 14) +
    place(...from, contract(43, 12) + place(0, -24, layers(32, Number(r.after) / 1500, 'white', 8))) +
    place(...to, tray(43) + place(0, -5, layers(32, Number(r.wallet) / 1500, 'hot', 8))) +
    place(...check, gate(r.ok, !r.ok)) +
    pair(82, 232, 'In custody', count(r.after), false) +
    pair(398, 232, 'Bob receives', count(r.wallet)) +
    pair(240, 35, 'Limit if released', count(r.proposed)) +
    pair(240, 220, 'Debt', count(r.owed), false) +
    label(240, 297, r.ok ? 'Withdrawal approved' : 'Withdrawal blocked', accent, 17) +
    shipment(r.ok ? [from, check, to] : [from, [209, 179], from], 0, 1, coin(12, 'white'))
  );
}
function bidView(r: ReturnType<ReturnType<typeof bidExperiment>>) {
  const bidder: Point = [74, 164],
    sale: Point = [235, 164],
    fee: Point = [405, 66],
    repay: Point = [405, 262];
  return (
    lattice(30, 83, 15, 21) +
    conveyor(bidder, sale, 13) +
    conveyor(sale, repay, 12) +
    conveyor(sale, fee, 9) +
    place(...bidder, tray(44) + place(0, -5, layers(36, Number(r.remaining) / 9000, 'hot', 9))) +
    place(...sale, gate(r.ok, !r.ok)) +
    place(...fee, tray(28) + (Number(r.fee) ? place(0, -5, coin(10)) : '')) +
    place(...repay, tray(33) + (Number(r.paid) ? place(0, -5, coin(18)) : '')) +
    pair(74, 30, 'Bid', count(r.bid)) +
    pair(235, 65, 'Cost', count(r.cost)) +
    pair(74, 219, 'Bid left', count(r.remaining)) +
    pair(406, 117, 'Fee', count(r.fee)) +
    pair(404, 306, 'Repayment', count(r.paid)) +
    label(220, 217, r.ok ? 'Sold' : 'Bid too low', accent, 16) +
    label(28, 300, r.ok ? 'Bidder receives' : 'Custody keeps', ink, 14, 'start') +
    label(28, 323, count(r.ok ? r.received : r.custody) + ' units', accent, 16, 'start') +
    (r.ok
      ? shipment([bidder, sale], 0, 0.4) +
        shipment([sale, repay], 0.4, 1) +
        shipment([sale, fee], 0.4, 1, coin(8))
      : shipment([bidder, [205, 164], bidder]))
  );
}

export function anchor(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const market = anchorMarket(chain, bundle);
  const hall = 'Anchor money market',
    fund = 'Yield reserve per epoch',
    burn = 'aUST redemption',
    lock = 'Collateral withdrawal';
  return {
    'anchor-market': {
      title: hall,
      controls: { loan: loanSize },
      run(p) {
        const r = market.interest(p);
        return picture(
          hall,
          374,
          `Alice deposits ${count(r.deposit)} uusd. Bob borrows ${count(r.borrowed)} uusd. The loan earns ${count(r.earned)} uusd in interest and the reserve adds ${count(r.sent)} uusd.`,
          overview(r),
          [
            ['Alice deposits (uusd)', count(r.deposit)],
            ['Alice receives (aUST)', count(r.minted)],
            ['Bob locks (units)', count(r.held)],
            ['Bob borrows (uusd)', count(r.borrowed)],
            ['Loan interest (uusd)', count(r.earned)],
            ['Reserve payment (uusd)', count(r.sent)],
            ['Gain for all depositors (uusd)', count(r.gain)],
            ['uusd per aUST', r.rate],
          ],
        );
      },
    },
    'anchor-reserve': {
      title: fund,
      controls: { funding: buffer },
      run(p) {
        const r = market.interest(p);
        return picture(
          fund,
          354,
          `The loan earns ${count(r.earned)} uusd. The reserve pays ${count(r.sent)} of the ${count(r.short)} uusd gap, leaving ${count(r.after)} in reserve. ${Number(r.missing) ? 'Depositors earn ' + count(r.missing) + ' uusd less than the target.' : 'Depositors earn the target amount.'}`,
          reserve(r),
          [
            ['Starting reserve', count(r.before)],
            ['Loan principal', count(r.borrowed)],
            ['Target interest', count(r.target)],
            ['Borrower interest', count(r.earned)],
            ['Gap before subsidy', count(r.short)],
            ['Reserve payment', count(r.sent)],
            ['Reserve left', count(r.after)],
            ['Depositors earn', count(r.gain)],
            ['Unfilled gap', count(r.missing)],
          ],
          ['Epoch of ' + r.blocks + ' blocks', 'uusd'],
        );
      },
    },
    'anchor-aust': {
      title: burn,
      controls: { receipts: depositSize },
      run({ receipts }) {
        const r = market.redeem(receipts),
          a = r.before,
          b = r.after;
        return picture(
          burn,
          359,
          `Alice receives ${count(r.minted)} aUST units. She can redeem them for ${count(a.payout)} uusd before settlement or ${count(b.payout)} uusd after it.`,
          redemption(r),
          [
            ['Deposit (uusd)', count(r.deposit), count(r.deposit)],
            ['Minted (aUST)', count(r.minted), count(r.minted)],
            ['Burned (aUST)', count(a.burned), count(b.burned)],
            ['Left (aUST)', a.left, b.left],
            ['uusd per aUST', a.rate, b.rate],
            ['Gain (uusd)', count(a.gain), count(b.gain)],
            ['Payout (uusd)', count(a.payout), count(b.payout)],
          ],
          ['Redemption', 'Block ' + a.height, 'Block ' + b.height],
        );
      },
    },
    'anchor-collateral': {
      title: lock,
      controls: {
        quote: range('Price in uusd', 6, 16, 12),
        unlock: range('Units to unlock', 1000, 50000, 20000, 1000),
      },
      run({ quote, unlock }) {
        const r = market.release(quote, unlock);
        return picture(
          lock,
          318,
          `At ${quote} uusd per unit, releasing ${count(unlock)} units would leave a limit of ${count(r.proposed)} uusd against ${count(r.owed)} owed. ${r.ok ? 'Bob withdraws the released units.' : 'The overseer keeps all the collateral locked.'}`,
          releaseView(r),
          [
            ['Price per unit (uusd)', quote],
            ['Requested units', count(unlock)],
            ['Debt (uusd)', count(r.owed)],
            ['Original limit (uusd)', count(r.initial)],
            ['Proposed limit (uusd)', count(r.proposed)],
            ['Final limit (uusd)', count(r.limit)],
            ['Custody before', count(r.before)],
            ['Custody after', count(r.after)],
            ['Bob’s wallet', count(r.wallet)],
          ],
        );
      },
    },
  };
}
export function anchorBid(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const bid = bidExperiment(chain, bundle),
    title = 'Liquidation bid';
  const { min, max, value } = bundle.scenario.parameters!.price;
  return {
    'anchor-bid': {
      title,
      controls: { sale: range('Price in uusd', min, max, value) },
      run({ sale }) {
        const r = bid(sale);
        return picture(
          title,
          348,
          r.ok
            ? `The bidder buys ${count(r.received)} units for ${count(r.cost)} uusd. The market gets ${count(r.paid)} and the reserve gets ${count(r.fee)}.`
            : `The cost of ${count(r.cost)} uusd exceeds the bid. Custody keeps all ${count(r.custody)} units and the bid stays at ${count(r.remaining)} uusd.`,
          bidView(r),
          [
            ['Price per unit (uusd)', r.price],
            ['Collateral units', count(r.units)],
            ['Full value (uusd)', count(r.value)],
            ['Discount', Number(r.discount) * 100 + '%'],
            ['Cost (uusd)', count(r.cost)],
            ['Bid (uusd)', count(r.bid)],
            ['Bid left (uusd)', count(r.remaining)],
            ['Fee rate', Number(r.feeRate) * 100 + '%'],
            ['Fee (uusd)', count(r.fee)],
            ['Repayment (uusd)', count(r.paid)],
            ['Units in custody', count(r.custody)],
            ['Bidder’s units', count(r.received)],
          ],
        );
      },
    },
  };
}
