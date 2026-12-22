import type { Bundle, Engine } from '../index';
import { checked, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  beam,
  belt,
  contract,
  gate,
  ink,
  label,
  lattice,
  layers,
  legend,
  place,
  project,
  repeat,
  shipment,
  slab,
  tile,
  tray,
  type Point,
} from './grid';

const token = 'contract0';
const plate = slab(13, 4, 0, 'hot') + tile(8, 4, ink);
function punch() {
  const support = (i: number) => place(...project(i * 22, 0), slab(6, 52, 21, 'white'));
  return (
    contract(43, 12) +
    support(-1) +
    slab(21, 5, 21, 'hot') +
    '<g data-stroke="20">' +
    slab(9, 18, 55) +
    slab(19, 8, 47, 'white') +
    '</g>' +
    support(1) +
    beam(58, 31, 8, 73, 'dark') +
    slab(17, 5, 81, 'hot')
  );
}
export function cw20(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const start = setup(chain, bundle, 1);
  function record() {
    const amount = (address: string) => Number(query(chain, token, { balance: { address } }));
    const { total_supply: supply } = query(chain, token, { token_info: {} });
    return {
      alice: amount('alice'),
      bob: amount('bob'),
      carol: amount('carol'),
      supply: Number(supply),
    };
  }
  const initial = record();
  const onward = (bundle.scenario.steps[2].msg as { transfer: { amount: number } }).transfer.amount;
  const transfer = range('Alice sends', 1, initial.alice, 45, 1, 'INK');
  function send(amount: number, second: boolean) {
    chain.restore(start);
    checked(chain.execute('alice', token, { transfer: { recipient: 'bob', amount } }, []));
    const before = record();
    const tx = second
      ? chain.execute('bob', token, { transfer: { recipient: 'carol', amount: onward } }, [])
      : null;
    const after = record();
    return { before, after, tx };
  }
  const title = 'CW20 balance ledger',
    payments = 'Transfers between accounts',
    issue = 'Mint and burn transactions';
  const drawer = (n: number, hot: boolean) =>
    contract(34, 10) +
    slab(27, 5, 19, 'dark') +
    place(0, -28, layers(23, (71 * n) / initial.supply, hot ? 'hot' : 'white', 7));
  return {
    'cw20-ledger': {
      title,
      controls: { amount: transfer },
      run({ amount }) {
        const { after } = send(amount, false);
        const route: Point[] = [
          [73, 171],
          [240, 131],
          [407, 171],
        ];
        return picture(
          title,
          260,
          'The token debits Alice and credits Bob with ' +
            fmt(after.bob) +
            ' INK. The ledger still accounts for ' +
            fmt(after.supply) +
            ' INK.',
          lattice(31, 80, 15, 15) +
            belt(route) +
            place(240, 131, punch()) +
            place(73, 171, drawer(after.alice, false)) +
            place(407, 171, drawer(after.bob, true)) +
            place(
              240,
              178,
              beam(46, 46, 8, 0, 'dark') +
                repeat(4, (i) => slab(18, 3, 9 + 4 * i, i === 3 ? 'hot' : 'white')),
            ) +
            legend(73, 218, 'Alice', after.alice + ' INK', ink) +
            legend(240, 218, 'Total supply', after.supply + ' INK', ink) +
            legend(407, 218, 'Bob', after.bob + ' INK') +
            label(73, 39, 'Debit ' + amount, ink, 14) +
            label(407, 39, 'Credit ' + amount, accent, 14) +
            shipment(route, 0, 1, plate),
          [
            ['Alice', initial.alice, after.alice],
            ['Bob', initial.bob, after.bob],
            ['Total supply', initial.supply, after.supply],
          ],
          ['INK', 'Before', 'After'],
        );
      },
    },
    'cw20-transfer': {
      title: payments,
      controls: { amount: transfer },
      run({ amount }) {
        const { before, after, tx } = send(amount, true);
        const one: Point[] = [
            [64, 158],
            [223, 158],
          ],
          two: Point[] = [
            [223, 158],
            [320, 158],
            [410, 158],
          ];
        return picture(
          payments,
          238,
          'Alice sends Bob ' +
            amount +
            ' INK. ' +
            (tx!.ok
              ? 'Bob pays Carol ' + after.carol + ' INK.'
              : 'Bob needs ' + onward + ' INK to pay Carol. His earlier transfer from Alice stands.'),
          belt(one) +
            belt(two) +
            place(64, 158, drawer(after.alice, false)) +
            place(223, 158, drawer(after.bob, true)) +
            place(410, 158, drawer(after.carol, true)) +
            place(320, 158, gate(tx!.ok, !tx!.ok)) +
            legend(355, 43, 'Bob sends ' + onward, tx!.ok ? 'Paid' : 'Rejected') +
            legend(64, 199, 'Alice', after.alice + ' INK', ink) +
            legend(223, 199, 'Bob', after.bob + ' INK') +
            legend(410, 199, 'Carol', after.carol + ' INK') +
            shipment(one, 0, 0.47, plate) +
            shipment(tx!.ok ? two : [two[0], [304, 158], two[0]], 0.47, 1, plate),
          [
            ['Alice', before.alice, after.alice],
            ['Bob', before.bob, after.bob],
            ['Carol', before.carol, after.carol],
            ['Total supply', before.supply, after.supply],
          ],
          ['INK', 'After Alice', 'After Bob'],
        );
      },
    },
    'cw20-supply': {
      title: issue,
      controls: {
        mint: range('Mint for Bob', 1, 100, 20, 1, 'INK'),
        burn: range('Bob burns', 0, 120, 10, 1, 'INK'),
      },
      run({ mint, burn }) {
        chain.restore(start);
        checked(chain.execute('alice', token, { mint: { recipient: 'bob', amount: mint } }, []));
        const before = record();
        const tx = chain.execute('bob', token, { burn: { amount: burn } }, []);
        const after = record(),
          burned = before.supply - after.supply;
        const route: Point[] = [
          [69, 155],
          [240, 155],
          [408, 155],
        ];
        return picture(
          issue,
          232,
          'The mint brings supply to ' +
            before.supply +
            ' INK. ' +
            (tx.ok
              ? 'Bob burns ' + burned + ' INK, leaving ' + after.supply + ' in circulation.'
              : burn
                ? 'Bob cannot burn more than he owns. His balance stays at ' + after.bob + ' INK.'
                : 'The token rejects a burn of zero.'),
          belt(route) +
            place(69, 155, punch()) +
            place(240, 155, drawer(after.bob, true)) +
            place(408, 155, gate(tx.ok, !tx.ok)) +
            legend(396, 39, 'Supply', after.supply + ' INK', ink) +
            legend(69, 195, 'Minted', mint + ' INK') +
            legend(240, 195, 'Bob holds', after.bob + ' INK') +
            legend(408, 195, 'Burn', tx.ok ? burned + ' INK' : 'Rejected') +
            shipment(route.slice(0, 2), 0, 0.5, plate) +
            shipment(tx.ok ? route.slice(1) : [route[1], [390, 155], route[1]], 0.5, 1, plate),
          [
            ['Alice', initial.alice, before.alice, after.alice],
            ['Bob', initial.bob, before.bob, after.bob],
            ['Supply', initial.supply, before.supply, after.supply],
          ],
          ['INK', 'Initial', 'Mint', 'Burn'],
        );
      },
    },
  };
}
