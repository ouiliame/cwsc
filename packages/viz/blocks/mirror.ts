import type { Bundle, Engine } from '../index';
import { balance, checked, fmt, picture, query, range, setup, type Panel } from './experiment';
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
  meter,
  path,
  place,
  project,
  rule,
  shipment,
  slab,
  tile,
  tray,
  wire,
} from './grid';

function press() {
  const post = (d: number) =>
    place(...project(d, 0), slab(8, 84, 22) + slab(12, 5, 25, 'white') + slab(12, 5, 91, 'white'));
  return (
    contract(58, 14) +
    post(-31) +
    slab(25, 6, 23, 'white') +
    slab(19, 7, 29, 'hot') +
    '<g data-stroke="14">' +
    slab(23, 8, 51) +
    slab(12, 39, 59, 'white') +
    '</g>' +
    post(31) +
    beam(82, 24, 10, 97) +
    beam(75, 18, 4, 107, 'hot') +
    slab(8, 6, 111)
  );
}
function column(amount: number, capacity: number, hot = false) {
  return tray(38) + place(0, -5, layers(28, (amount * 87) / capacity, hot ? 'hot' : 'white', 14));
}
export function mirror(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const seed = setup(chain, bundle, 2);
  const [, , trial, entry, withdraw, burn] = bundle.scenario.steps;
  const max = Number(entry.funds![0].amount);
  const denom = entry.funds![0].denom;
  const opening = (amount: number, ratio: string) => {
    chain.restore(seed);
    const msg = structuredClone(entry.msg) as {
      open_position: { collateral_ratio: string; collateral: { amount: string } };
    };
    msg.open_position.collateral.amount = String(amount);
    msg.open_position.collateral_ratio = ratio;
    return chain.execute(entry.sender, 'contract1', msg, [{ denom, amount: String(amount) }]);
  };
  const failure = chain.execute(trial.sender, 'contract1', trial.msg!, trial.funds!);
  const minimum = Number(failure.error?.match(/ratio is ([\d.]+)/)?.[1]);
  if (!minimum) throw Error('Missing minimum collateral ratio');
  const read = () => {
    const position = chain.query('contract1', { position: { position_idx: '1' } });
    return {
      wallet: balance(chain, 'alice', denom),
      locked: balance(chain, 'contract1', denom),
      tokens: Number(query(chain, 'contract0', { balance: { address: 'alice' } }).balance),
      supply: Number(query(chain, 'contract0', { token_info: {} }).total_supply),
      debt: position.ok ? Number(position.data.asset.amount) : null,
    };
  };
  checked(opening(max, String(minimum)));
  const issued = read().tokens;
  const mint = 'Mirror synthetic token mint',
    collateral = 'Minimum collateral ratio',
    release = 'Debt and collateral withdrawal';
  return {
    'mirror-press': {
      title: mint,
      controls: { deposit: range('Deposit', 100000, max, max, 10000, denom) },
      run({ deposit }) {
        const tx = checked(opening(deposit, String(minimum)));
        const r = read();
        return picture(
          mint,
          332,
          `Alice locks ${fmt(r.locked)} ${denom}. The token contract issues ${fmt(r.tokens)} SYN. The mint records the same amount as Alice’s debt.`,
          lattice(34, 108, 15, 15) +
            conveyor([60, 150], [240, 254], 15) +
            conveyor([240, 254], [420, 150], 15) +
            place(240, 254, press()) +
            place(60, 150, tray(36) + place(0, -5, coin(19))) +
            place(420, 150, tray(36) + place(0, -5, coin(19, 'white'))) +
            wire(
              [
                [240, 99],
                [240, 68],
              ],
              true,
            ) +
            label(240, 30, 'Debt recorded', dim) +
            label(240, 54, fmt(r.debt!) + ' SYN', accent, 16) +
            label(60, 76, 'Alice locks') +
            label(60, 100, fmt(r.locked), accent, 16) +
            label(60, 202, denom) +
            label(420, 76, 'Alice gets') +
            label(420, 100, fmt(r.tokens), ink, 16) +
            label(420, 202, 'SYN') +
            label(240, 314, 'Mint · ' + minimum + '× collateral', ink, 15) +
            shipment(
              [
                [60, 150],
                [240, 254],
              ],
              0,
              0.46,
            ) +
            shipment(
              [
                [240, 254],
                [420, 150],
              ],
              0.59,
              1,
              coin(11, 'white'),
            ),
          [
            ['Deposit in ' + denom, fmt(tx.funds[0].amount)],
            ['Locked', fmt(r.locked)],
            ['SYN issued', fmt(r.supply)],
            ['Alice’s SYN', fmt(r.tokens)],
            ['Debt in SYN', fmt(r.debt!)],
          ],
        );
      },
    },
    'mirror-ratio': {
      title: collateral,
      controls: { ratio: range('Collateral ratio', 100, 300, minimum * 100, 1, '%') },
      run({ ratio }) {
        const tx = opening(max, String(ratio / 100));
        if (!tx.ok && tx.error !== failure.error) throw Error(tx.error);
        const r = read();
        const marker = 60 + (360 * (ratio - 100)) / 200;
        const limit = 60 + (360 * (minimum * 100 - 100)) / 200;
        return picture(
          collateral,
          310,
          tx.ok
            ? `At ${ratio}%, the mint records ${fmt(r.debt!)} SYN of debt and Alice receives ${fmt(r.tokens)} SYN.`
            : `The mint requires ${minimum * 100}% collateral. Alice keeps all ${fmt(r.wallet)} ${denom} and owes nothing.`,
          path('M60,58H420', dim) +
            place(limit, 58, path('M0,-14V18', ink)) +
            label(limit, 30, 'Minimum ' + minimum * 100 + '%') +
            place(marker, 58, tile(10, 0, accent, accent)) +
            label(240, 94, ratio + '%', accent, 18) +
            conveyor([90, 222], [390, 222], 12) +
            place(90, 222, column(tx.ok ? r.locked : r.wallet, max, true)) +
            place(240, 222, gate(tx.ok, !tx.ok)) +
            place(390, 222, column(r.tokens, max)) +
            label(90, 266, tx.ok ? 'Mint holds' : 'Alice keeps') +
            label(90, 289, fmt(max) + ' ' + denom, accent, 14) +
            label(390, 266, 'SYN issued') +
            label(390, 289, fmt(r.supply), ink, 16) +
            label(240, 150, tx.ok ? 'Approved' : 'Too low', accent, 15) +
            (tx.ok
              ? shipment(
                  [
                    [90, 222],
                    [240, 222],
                  ],
                  0,
                  0.5,
                ) +
                shipment(
                  [
                    [240, 222],
                    [390, 222],
                  ],
                  0.5,
                  1,
                  coin(11, 'white'),
                )
              : shipment([
                  [90, 222],
                  [240, 222],
                  [90, 222],
                ])),
          [
            ['Requested ratio', ratio + '%'],
            ['Minimum', minimum * 100 + '%'],
            ['Alice’s ' + denom, fmt(r.wallet)],
            ['Locked ' + denom, fmt(r.locked)],
            ['Debt in SYN', r.debt === null ? 'No position' : fmt(r.debt)],
            ['SYN supply', fmt(r.supply)],
          ],
        );
      },
    },
    'mirror-burn': {
      title: release,
      controls: { burn: range('Burn', 0, issued, Math.floor(issued / 2), 1, 'SYN') },
      run(values) {
        // A different opening truncates the previous branch, so recreate the
        // position before each repayment, even for a zero burn.
        checked(opening(max, String(minimum)));
        if (values.burn) {
          const msg = structuredClone(burn.msg) as { send: { amount: string } };
          msg.send.amount = String(values.burn);
          checked(chain.execute(burn.sender, 'contract0', msg, []));
        }
        const paid = read();
        const result = chain.execute(withdraw.sender, 'contract1', withdraw.msg!, []);
        if (!result.ok && result.error !== 'Outstanding debt') throw Error(result.error);
        const r = read();
        const closed = r.debt === null;
        return picture(
          release,
          296,
          closed
            ? `Burning all ${fmt(issued)} SYN clears the debt. The withdrawal returns ${fmt(r.wallet)} ${denom} and removes the position.`
            : `Alice still owes ${fmt(r.debt!)} SYN. Her request for the entire deposit fails. The mint keeps ${fmt(r.locked)} ${denom} locked.`,
          label(86, 31, 'Debt in SYN') +
            label(240, 31, 'Locked ' + denom) +
            label(394, 31, 'Alice’s ' + denom) +
            place(40, 191, meter(100, 10, -1)) +
            place(86, 196, column(paid.debt!, issued, true)) +
            conveyor([240, 196], [394, 196], 12) +
            place(240, 196, column(r.locked, max)) +
            place(317, 196, gate(result.ok, !result.ok)) +
            place(394, 196, column(r.wallet, max, true)) +
            path('M163,57V228', rule) +
            [paid.debt!, r.locked, r.wallet]
              .map((a, i) => label(86 + i * 154, 247, fmt(a), i === 1 ? ink : accent, 16))
              .join('') +
            label(240, 278, closed ? 'Position closed' : 'Withdrawal blocked', accent, 16) +
            shipment([[240, 196], [317, 196], closed ? [394, 196] : [240, 196]]),
          [
            ['SYN burned', fmt(issued - paid.supply), fmt(issued - r.supply)],
            ['SYN supply', fmt(paid.supply), fmt(r.supply)],
            ['Debt in SYN', fmt(paid.debt!), closed ? 'No position' : fmt(r.debt!)],
            ['Locked ' + denom, fmt(paid.locked), fmt(r.locked)],
            ['Alice’s ' + denom, fmt(paid.wallet), fmt(r.wallet)],
          ],
          ['Record', 'After burn', 'After request'],
        );
      },
    },
  };
}
