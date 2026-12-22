import type { Bundle, Engine } from '../index';
import { balance, checked, choose, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  beam,
  belt,
  coin,
  contract,
  gate,
  ink,
  label,
  lattice,
  layers,
  legend,
  path,
  place,
  project,
  shipment,
  slab,
  tray,
  wire,
  type Point,
} from './grid';

const address = 'contract0',
  alice = 'alice';
function safe(full: boolean) {
  return (
    contract(46, 14) +
    slab(37, 45, 23, 'dark') +
    slab(39, 5, 68, 'white') +
    place(...project(0, 17), beam(26, 3, 26, 32, full ? 'hot' : 'white')) +
    place(...project(0, 19), beam(5, 4, 12, 39, 'dark')) +
    path('M5,-47l26,-15m-26,19l26,-15', ink) +
    slab(19, 5, 73, 'dark') +
    (full ? place(0, -91, coin(14)) : '')
  );
}
const key =
  slab(10, 5, 0, 'hot') +
  place(...project(14, 0), beam(22, 5, 5, 0, 'hot')) +
  place(...project(22, 4), slab(5, 5, 0, 'hot'));
export function atomicSwap(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const scenario = structuredClone(bundle.scenario);
  const alternate = 'uosmo';
  // Fund both coins so the wrong denomination reaches the contract's guard.
  scenario.actors.alice.push({ ...scenario.actors.alice[0], denom: alternate });
  const start = setup(chain, { ...bundle, scenario }, 1);
  const { owner, allowed_denom: unit } = query(chain, address, { config: {} });
  const amount = range(
    'Deposit',
    1,
    balance(chain, alice, unit),
    scenario.parameters!.deposit.value,
    1,
    unit,
  );
  const capacity = amount.max;
  function deposit(n: number, denom: string) {
    chain.restore(start);
    return chain.execute(alice, address, { deposit: {} }, [{ denom, amount: String(n) }]);
  }
  function record(denom: string) {
    const cache = chain.query(address, { cache: {} }).data;
    const held = balance(chain, address, denom),
      wallet = balance(chain, alice, denom);
    return {
      held,
      wallet,
      cache,
      rows: [
        ['Denomination', denom],
        ['Depositor', cache?.sender_address ?? 'Empty'],
        ['Recorded amount', cache?.deposited_amount.amount ?? 'Empty'],
        ['Alice', wallet],
        ['Contract', held],
        ['Owner', balance(chain, owner, denom)],
      ] as (string | number)[][],
    };
  }
  function refund(n: number, who: string, again: boolean) {
    checked(deposit(n, unit));
    const before = record(unit);
    const withdraw = () => chain.execute(who, address, { withdraw: {} }, []);
    const first = withdraw(),
      tx = again ? withdraw() : first;
    const after = record(unit);
    return {
      ...after,
      first,
      tx,
      paid: after.wallet - before.wallet,
      rows: [
        ['Deposit', before.held],
        ['Caller', who],
        ['First request', first.error ?? 'Refunded'],
        ['Second request', again ? (tx.error ?? 'Refunded') : 'None'],
        ...after.rows,
      ],
    };
  }
  const title = 'AtomicSwap deposit and refund',
    slot = 'Deposit record and denomination',
    auth = 'Refund authorization';
  return {
    'atomic-safe': {
      title,
      controls: {
        amount,
        release: choose('Payment stage', ['Deposit', 'Owner refunds'], 1),
      },
      run({ amount, release }) {
        if (release) refund(amount, owner, false);
        else checked(deposit(amount, unit));
        const { wallet, held, rows } = record(unit);

        const inbound: Point[] = [
            [75, 151],
            [169, 97],
            [240, 138],
          ],
          out: Point[] = [
            [240, 138],
            [146, 192],
            [75, 151],
          ],
          control: Point[] = [
            [407, 138],
            [326, 91],
            [240, 138],
          ];
        return picture(
          title,
          263,
          release
            ? 'The owner releases the deposit. Alice receives her ' + fmt(amount) + ' ' + unit + ' back.'
            : 'The contract holds ' + fmt(held) + ' ' + unit + ' until the owner authorizes a refund.',
          lattice(32, 67, 15, 18) +
            belt(inbound) +
            belt(out) +
            wire(control) +
            place(240, 138, safe(!!held)) +
            place(75, 151, tray(35) + place(0, -5, layers(21, (44 * wallet) / capacity, 'hot', 10))) +
            place(407, 138, tray(35) + place(-9, -10, key)) +
            label(94, 57, 'Deposit ' + amount, accent, 14) +
            label(392, 57, release ? 'Authorize' : 'Waiting', ink, 14) +
            legend(75, 218, 'Alice', wallet + ' ' + unit) +
            legend(240, 218, 'Deposit slot', held ? held + ' ' + unit : 'Empty') +
            legend(407, 218, 'Owner', 'Refund key', ink) +
            shipment(inbound, 0, release ? 0.35 : 1) +
            (release ? shipment(control, 0.35, 0.65, key) + shipment(out, 0.65, 1) : ''),
          [['Deposit', amount], ...rows],
        );
      },
    },
    'atomic-deposit': {
      title: slot,
      controls: {
        amount: { ...amount, unit: '' },
        wrong: choose('Attached coin', [unit, alternate]),
      },
      run({ amount, wrong }) {
        const denom = wrong ? alternate : unit,
          tx = deposit(amount, denom);
        const { wallet, held, cache, rows } = record(denom);
        const route: Point[] = [
          [71, 143],
          [239, 143],
          [409, 143],
        ];
        return picture(
          slot,
          232,
          tx.ok
            ? 'The slot records ' + cache.sender_address + ' and ' + held + ' ' + denom + '.'
            : 'The contract accepts only ' + unit + '. Alice keeps all ' + wallet + ' ' + denom + '.',
          belt(route) +
            place(71, 143, tray(36) + place(0, -5, layers(24, (75 * wallet) / capacity, 'white', 10))) +
            place(239, 143, gate(tx.ok, !tx.ok)) +
            place(409, 143, safe(!!held)) +
            legend(239, 42, 'Allowed coin', unit, ink) +
            legend(71, 189, 'Alice', wallet + ' ' + denom) +
            legend(239, 189, 'Deposit', tx.ok ? 'Accepted' : 'Rejected') +
            legend(409, 189, 'Slot', cache ? held + ' ' + denom : 'Empty') +
            shipment(tx.ok ? route : [route[0], [218, 143], route[0]]),
          [...rows, ['Deposit result', tx.error ?? 'Accepted']],
        );
      },
    },
    'atomic-refund': {
      title: auth,
      controls: {
        caller: choose('Refund request', ['Alice', 'Owner', 'Owner twice'], 1),
      },
      run({ caller }) {
        const { held, paid, tx, first, rows } = refund(amount.value, caller ? owner : alice, caller === 2);
        const control: Point[] = [
            [239, 66],
            [239, 144],
          ],
          route: Point[] = [
            [75, 144],
            [239, 144],
            [405, 144],
          ];
        return picture(
          auth,
          233,
          caller === 2
            ? 'The first call returns ' + paid + ' ' + unit + ' to Alice. The next finds no deposit.'
            : tx.ok
              ? 'The owner releases ' + paid + ' ' + unit + ' to Alice.'
              : 'Alice cannot release her own deposit. The contract still holds ' + held + ' ' + unit + '.',
          wire(control) +
            belt(route) +
            place(75, 144, safe(!!held)) +
            place(239, 144, gate(tx.ok, !tx.ok)) +
            place(405, 144, tray(35) + (paid ? place(0, -5, coin(18)) : '')) +
            place(239, 66, tray(20) + place(-8, -9, key)) +
            label(239, 29, caller ? 'Owner' : 'Alice', ink, 14) +
            legend(75, 191, 'Held', held + ' ' + unit) +
            legend(239, 191, 'Last call', tx.error ?? 'Paid') +
            legend(405, 191, 'Alice gets', paid + ' ' + unit) +
            shipment(first.ok ? control : [...control, control[0]], 0, first.ok ? 0.33 : 1, key) +
            (first.ok ? shipment(route, 0.33, caller === 2 ? 0.69 : 1) : '') +
            (caller === 2 ? shipment([...control, control[0]], 0.69, 1, key) : ''),
          rows,
        );
      },
    },
  };
}
