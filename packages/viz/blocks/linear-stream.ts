import type { Bundle, Engine } from '../index';
import { balance, choose, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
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
  repeat as copies,
  shipment,
  slab,
  tray,
  wire,
  type Point,
} from './grid';

const address = 'contract0',
  day = 86400;
export function linearStream(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const start = setup(chain, bundle, 1);
  const { duration, recipient, denom } = chain.contracts[0].state;
  const read = (key: string) => Number(query(chain, address, { [key]: {} }));
  const total = read('total_to_vest'),
    days = duration / day;
  const elapsed = range('Elapsed time', 0, days * 24, 48, 1, 'hours');
  function release(hours: number, caller: string, amount?: number, repeat = false) {
    chain.restore(start);
    chain.advanceBlock(hours * 3600);
    const earned = read('vested'),
      before = read('distributable');
    const send = () =>
      chain.execute(
        caller,
        address,
        { distribute: amount === undefined ? {} : { amount: String(amount) } },
        [],
      );
    const first = send();
    const tx = repeat ? send() : first;
    const available = read('distributable'),
      paid = balance(chain, recipient, denom);
    return {
      earned,
      available,
      paid,
      tx,
      first,
      rows: [
        ['Deposit', total],
        ['Earned', earned],
        ['Available before', before],
        ['First call', first.error ?? 'Paid'],
        ['Second call', repeat ? (tx.error ?? 'Paid') : 'None'],
        ['Available now', available],
        ['Recipient', paid],
        ['Observer', balance(chain, 'observer', denom)],
        ['Stream balance', balance(chain, address, denom)],
      ] as (number | string)[][],
    };
  }
  const title = 'Payment schedule in uwork',
    vest = 'Earned and available uwork',
    caller = 'Payment caller and recipient';
  return {
    'stream-days': {
      title,
      controls: { hours: elapsed },
      run({ hours }) {
        const { earned, paid, rows } = release(hours, recipient);
        const steps: Point[] = Array.from({ length: days }, (_, i) => [91 + i * 42, 77 + i * 14]);
        const route: Point[] = [[44, 52], ...steps, [427, 189]];
        const sluice = steps
          .map(([x, y], i) => {
            const level = Math.max(0, Math.min(1, (earned / total) * days - i));
            return place(
              x,
              y,
              beam(39, 39, 82 - i * 10, 10 * i, 'dark') +
                beam(40, 40, 4, 82, 'steel') +
                beam(32, 32, 3, 86, level >= 1 ? 'hot' : 'white') +
                (level > 0 && level < 1
                  ? place(...project((level - 1) * 16, 0), beam(32 * level, 32, 1, 89, 'hot'))
                  : '') +
                place(...project(0, 18), beam(39, 3, 7, 89, 'white')),
            );
          })
          .join('');
        return picture(
          title,
          270,
          paid
            ? 'After ' +
                hours +
                (hours === 1 ? ' hour' : ' hours') +
                ' the recipient collects ' +
                fmt(paid) +
                ' of the ' +
                fmt(total) +
                ' uwork deposit.'
            : 'At the start of the stream the recipient has earned nothing.',
          lattice(23, 84, 16, 14) +
            legend(357, 35, 'Elapsed time', hours + ' hours') +
            place(44, 75, contract(26, 13) + place(0, -26, coin(15))) +
            place(0, 100, sluice) +
            belt([
              [343, 156],
              [427, 189],
            ]) +
            place(427, 189, tray(32) + (paid ? place(0, -5, coin(17)) : '')) +
            legend(98, 225, 'Deposit', fmt(total) + ' uwork', ink) +
            legend(382, 228, 'Recipient', fmt(paid) + ' uwork') +
            shipment(paid ? route : [route[0], route[1], route[0]]),
          rows,
        );
      },
    },
    'stream-earned': {
      title: vest,
      controls: {
        hours: elapsed,
        amount: range('Request', 0, total, 10000000, 1000000, 'uwork'),
      },
      run({ hours, amount }) {
        const { earned, available, paid, tx, rows } = release(hours, recipient, amount);
        const column = (n: number) => tray(39) + place(0, -5, layers(28, (92 * n) / total, 'hot', 9));
        const route: Point[] = [
          [80, 157],
          [240, 157],
          [400, 157],
        ];
        return picture(
          vest,
          234,
          (tx.ok
            ? 'The recipient collects ' + fmt(paid) + ' uwork.'
            : amount
              ? 'The request exceeds the earned amount.'
              : 'The stream rejects a zero payment.') +
            ' The recipient can still withdraw ' +
            fmt(available) +
            ' uwork.',
          belt(route) +
            place(80, 157, column(earned)) +
            place(240, 157, column(available)) +
            place(400, 157, column(paid)) +
            path('M29,46H451', ink, 'none', 'stroke-dasharray="4 5"') +
            label(240, 29, 'Full deposit · ' + fmt(total) + ' uwork') +
            legend(80, 198, 'Earned', fmt(earned)) +
            legend(240, 198, 'Still available', fmt(available)) +
            legend(400, 198, 'Paid', fmt(paid)) +
            shipment(tx.ok ? route : [route[0], route[1], route[0]]),
          [['Requested', amount], ...rows],
        );
      },
    },
    'stream-caller': {
      title: caller,
      controls: {
        observer: choose('Caller', ['Recipient calls', 'Observer calls'], 1),
        repeat: choose('Calls in this block', ['Once', 'Twice']),
      },
      run({ observer, repeat }) {
        const who = observer ? 'observer' : recipient;
        const { paid, first, tx, rows } = release(elapsed.value, who, undefined, !!repeat);
        const request: Point[] = [
            [64, 139],
            [155, 86],
            [240, 135],
          ],
          pay: Point[] = [
            [240, 135],
            [403, 135],
          ];
        return picture(
          caller,
          222,
          'The ' +
            (observer ? 'observer' : 'recipient') +
            ' calls distribute. The recipient gets ' +
            fmt(paid) +
            ' uwork.' +
            (repeat ? ' A second call in the same block fails because nothing more has accrued.' : ''),
          wire(request) +
            belt(pay) +
            place(64, 139, tray(32) + slab(16, 10, 5, 'white') + slab(12, 4, 15, 'hot')) +
            place(155, 86, gate(tx.ok, !tx.ok)) +
            place(
              240,
              135,
              contract(40, 16) + copies(4, (i) => slab(23, 3, 25 + 5 * i, i === 3 ? 'hot' : 'white')),
            ) +
            place(403, 135, tray(34) + place(0, -5, coin(19))) +
            legend(341, 36, 'Second call', repeat ? 'Rejected' : 'None') +
            legend(70, 180, 'Caller', observer ? 'Observer' : 'Recipient', ink) +
            legend(240, 180, 'Available', fmt(read('distributable'))) +
            legend(403, 180, 'Recipient', fmt(paid)) +
            shipment(request, 0, 0.38, slab(11, 4, 0, 'white')) +
            (first.ok ? shipment(pay, 0.38, repeat ? 0.72 : 1) : '') +
            (repeat ? shipment([request[0], request[1], request[0]], 0.72, 1, slab(11, 4, 0, 'white')) : ''),
          [['Caller', who], ...rows],
        );
      },
    },
  };
}
