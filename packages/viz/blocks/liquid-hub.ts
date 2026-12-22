import type { Bundle, Engine } from '../index';
import { balance, checked, choose, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  belt,
  coin,
  contract,
  gate,
  ink,
  label,
  lattice,
  layers,
  legend,
  line,
  meter,
  place,
  repeat,
  shipment,
  slab,
  tile,
  tray,
  wire,
  type Point,
} from './grid';

const slip = slab(15, 3, 0, 'hot') + tile(10, 3, ink);
function reservoir(level: number) {
  return (
    contract(49, 15) +
    slab(39, 6, 24, 'white') +
    place(0, -35, layers(33, level, 'hot', 11)) +
    repeat(2, (i) => place(i ? 37 : -37, 0, slab(4, 58, 24))) +
    slab(41, 4, 82) +
    slab(27, 3, 86, 'white') +
    slab(12, 6, 89, 'hot') +
    place(-51, -28, meter(70, 7, -1))
  );
}
const hub = 'contract1',
  token = 'contract0',
  first = 'user_1',
  next = 'user_2';
export function liquidHub(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const start = setup(chain, bundle, 2);
  const state = () => query(chain, hub, { state: {} });
  const held = (address: string) => Number(query(chain, token, { balance: { address } }).balance);
  const pay = (who: string, action: string, amount: number) =>
    checked(chain.execute(who, hub, { [action]: {} }, [{ denom: 'uluna', amount: String(amount) }]));
  const size = balance(chain, next, 'uluna');
  const amount = range('Receipts', 10000, 100000, 40000, 1000, 'BOND');
  const donation = range('Reward', 0, 50000, 25000, 1000, 'uluna');
  function bond(reward: number) {
    chain.restore(start);
    pay(first, 'bond', size);
    const before = state();
    if (reward) pay(first, 'donate', reward);
    const donated = state();
    pay(next, 'bond', size);
    return { before, donated, after: state(), a: held(first), b: held(next) };
  }
  function pool() {
    chain.restore(start);
    pay(first, 'bond', Number(bundle.scenario.steps[2].funds![0].amount));
    pay(first, 'donate', donation.value);
    return state();
  }
  const tower = 'Liquid staking deposits and receipts',
    rate = 'BOND exchange rate',
    transfer = 'Receipt balances',
    delay = 'Unbonding and withdrawal';
  return {
    'hub-tower': {
      title: tower,
      controls: { reward: donation },
      run({ reward }) {
        const { a, b, after } = bond(reward);
        const incoming: Point[] = [
            [61, 157],
            [141, 111],
            [240, 168],
          ],
          out: Point[] = [
            [240, 168],
            [339, 111],
            [419, 157],
          ];
        return picture(
          tower,
          258,
          'Each depositor sends ' +
            fmt(size) +
            ' uluna. The hub issues ' +
            fmt(a) +
            ' BOND to the first and ' +
            fmt(b) +
            ' to the second.',
          lattice(24, 86, 16, 13) +
            belt(incoming) +
            belt(out) +
            place(61, 157, tray(35) + place(0, -5, coin(19))) +
            place(141, 111, tray(21) + (reward ? place(0, -5, coin(11, 'white')) : '')) +
            place(339, 111, contract(24, 11) + slab(17, 4, 21, 'white') + slab(17, 3, 26, 'hot')) +
            place(419, 157, tray(35) + repeat(3, (i) => place(0, -6 - i * 5, slip))) +
            place(240, 168, reservoir((49 * Number(after.total_uluna)) / (2 * size + donation.max))) +
            legend(92, 38, 'Reward', fmt(reward) + ' uluna') +
            legend(393, 38, 'Token contract', 'Issues BOND', ink) +
            legend(70, 211, 'Two deposits', fmt(size) + ' each') +
            legend(240, 211, 'Hub balance', fmt(after.total_uluna) + ' uluna') +
            legend(410, 211, 'Receipts', fmt(after.total_ustake) + ' BOND') +
            shipment(incoming, 0, 0.3) +
            (reward ? shipment(incoming.slice(1), 0.3, 0.45, coin(11, 'white')) : '') +
            shipment(incoming, 0.45, 0.62) +
            shipment(out, 0.62, 1, slip),
          [
            ['Each bond (uluna)', size],
            ['Reward (uluna)', reward],
            ['Backing (uluna)', after.total_uluna],
            ['First holder (BOND)', a],
            ['Second holder (BOND)', b],
            ['Supply (BOND)', after.total_ustake],
          ],
        );
      },
    },
    'hub-rate': {
      title: rate,
      controls: { reward: donation },
      run({ reward }) {
        const { before, donated, after, a, b } = bond(reward);
        const column = (n: number) =>
          tray(42) +
          place(0, -5, layers(31, (84 * n) / a, n === a ? 'white' : 'hot', 6)) +
          place(-45, -5, meter(97, 9.7, -1));
        return picture(
          rate,
          233,
          reward
            ? 'After the reward, each BOND represents about ' +
                Number(donated.exchange_rate).toFixed(4) +
                ' uluna. The next deposit buys ' +
                fmt(b) +
                ' BOND after rounding down.'
            : 'Without a reward, the same deposit buys the same ' + fmt(b) + ' BOND both times.',
          line(
            [
              [53, 49],
              [427, 49],
            ],
            ink,
            'none',
            'stroke-dasharray="3 5"',
          ) +
            place(102, 151, column(a)) +
            place(378, 151, column(b)) +
            place(240, 157, contract(36, 10) + (reward ? place(0, -22, coin(17)) : '')) +
            legend(102, 188, 'First deposit', fmt(a) + ' BOND', ink) +
            legend(378, 188, 'Next deposit', fmt(b) + ' BOND') +
            legend(240, 70, 'Reward', fmt(reward) + ' uluna') +
            shipment(
              [
                [240, 143],
                [313, 103],
                [378, 151 - (97 * b) / a],
              ],
              0,
              1,
              slip,
            ),
          [
            ['Backing (uluna)', before.total_uluna, donated.total_uluna, after.total_uluna],
            ['Supply (BOND)', before.total_ustake, donated.total_ustake, after.total_ustake],
            ['uluna per BOND', before.exchange_rate, donated.exchange_rate, after.exchange_rate],
            ['New BOND', a, Number(donated.total_ustake) - Number(before.total_ustake), b],
          ],
          ['Record', 'First bond', 'Reward', 'Next bond'],
        );
      },
    },
    'hub-transfer': {
      title: transfer,
      controls: { amount: { ...amount, min: 0, max: 1100000, step: 10000 } },
      run({ amount }) {
        const before = pool(),
          initial = held(first),
          recipientBefore = held(next);
        const tx = chain.execute(first, token, { transfer: { recipient: next, amount: String(amount) } }, []);
        const after = state(),
          a = held(first),
          b = held(next);
        const route: Point[] = [
          [82, 157],
          [398, 157],
        ];
        const pile = (n: number) => tray(41) + place(0, -5, layers(30, (96 * n) / initial, 'hot', 7));
        return picture(
          transfer,
          241,
          (tx.ok
            ? 'The new holder receives ' + fmt(b) + ' BOND.'
            : amount
              ? 'The transfer exceeds the first holder’s balance.'
              : 'The token rejects a transfer of zero.') +
            ' The hub still backs ' +
            fmt(after.total_ustake) +
            ' BOND with ' +
            fmt(after.total_uluna) +
            ' uluna.',
          belt(route) +
            place(82, 157, pile(a)) +
            place(398, 157, pile(b)) +
            place(240, 157, gate(tx.ok, !tx.ok)) +
            legend(240, 38, 'Pool backing', fmt(after.total_uluna) + ' uluna', ink) +
            label(240, 90, tx.ok ? 'Transfer' : 'Rejected', accent) +
            legend(82, 195, 'First holder', fmt(a) + ' BOND') +
            legend(398, 195, 'New holder', fmt(b) + ' BOND') +
            shipment(tx.ok ? route : [route[0], [220, 157], route[0]], 0, 1, slip),
          [
            ['First holder', initial, a],
            ['New holder', recipientBefore, b],
            ['BOND supply', before.total_ustake, after.total_ustake],
            ['Backing (uluna)', before.total_uluna, after.total_uluna],
          ],
          ['Record', 'Before', 'After'],
        );
      },
    },
    'hub-delay': {
      title: delay,
      controls: {
        amount,
        atRelease: choose('Withdrawal time', ['One block early', 'At release']),
      },
      run({ amount, atRelease }) {
        const initial = pool();
        checked(chain.execute(first, token, { transfer: { recipient: next, amount: String(amount) } }, []));
        const send = structuredClone(bundle.scenario.steps[6].msg) as {
          send: { amount: string };
        };
        send.send.amount = String(amount);
        const burn = checked(chain.execute(next, token, send, []));
        const {
          amount: claim,
          ready: { at_height: release },
        } = chain.contracts[1].state.claims[next];
        const before = balance(chain, next, 'uluna');
        for (let h = burn.block.height; h < release - 1 + atRelease; h++) chain.advanceBlock();
        const tx = chain.execute(next, hub, { withdraw_unbonded: {} }, []);
        const after = state(),
          paid = balance(chain, next, 'uluna') - before;
        const route: Point[] = [
          [80, 140],
          [240, 140],
          [400, 140],
        ];
        return picture(
          delay,
          222,
          'The hub burns ' +
            fmt(amount) +
            ' BOND and reserves ' +
            fmt(claim) +
            ' uluna. ' +
            (tx.ok ? 'The holder collects the claim.' : 'The withdrawal fails. The claim stays open.'),
          belt(route) +
            wire([
              [80, 69],
              [400, 69],
            ]) +
            repeat(release - burn.block.height + 1, (i) =>
              place(
                80 + (320 * i) / (release - burn.block.height),
                69,
                slab(9, 4, 0, i + burn.block.height === tx.block.height ? 'hot' : 'white') +
                  label(0, -24, 'Block ' + (i + burn.block.height)),
              ),
            ) +
            place(80, 140, contract(35, 12) + (tx.ok ? '' : place(0, -25, coin(18)))) +
            place(240, 140, gate(tx.ok, !tx.ok)) +
            place(400, 140, tray(35) + (tx.ok ? place(0, -5, coin(18)) : '')) +
            legend(80, 179, 'Pending', fmt(after.unbonding) + ' uluna') +
            legend(240, 179, 'Release', 'Block ' + release, ink) +
            legend(400, 179, 'Paid', fmt(paid) + ' uluna') +
            shipment(tx.ok ? route : [route[0], [222, 140], route[0]]),
          [
            ['Supply before (BOND)', initial.total_ustake],
            ['Supply after (BOND)', after.total_ustake],
            ['Claim (uluna)', claim],
            ['Release height', release],
            ['Request height', tx.block.height],
            ['Withdrawal', tx.error ?? 'Paid'],
            ['Pending (uluna)', after.unbonding],
            ['Paid (uluna)', paid],
          ],
        );
      },
    },
  };
}
