import { Recorder, type Bundle, type Engine, type Frame } from '../index';
import { choose, fmt, picture, type Panel } from './experiment';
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
  paper,
  path,
  place,
  repeat,
  rule,
  shipment,
  slab,
  tile,
  tray,
  wire,
} from './grid';

function safe(open: boolean) {
  const dial =
    '<circle r="11" fill="var(--paper)" stroke="var(--ink)"/>' +
    repeat(
      6,
      (i) =>
        `<g transform="rotate(${60 * i})">${path('M0,-14V0', accent, 'none', 'stroke-width="2"')}</g>`,
    ) +
    '<circle r="3" fill="#ff7700"/>';
  const face = path('M-21,-22h42v44h-42Z', dim, paper);
  return (
    contract(60, 14) +
    slab(48, 54, 23, 'dark') +
    slab(51, 4, 77) +
    `<g transform="translate(-24 -44) skewY(30)">${face}${open ? path('M-18,-18h36v36h-36Z', dim, 'var(--signal)') : dial}</g>` +
    (open ? `<g transform="translate(-65 -45) skewY(-30)">${face}${dial}</g>` : '') +
    repeat(4, (i) => place(9 + i * 10, -(9 + i * 10) / Math.sqrt(3), path('M0,-34V-54', dim))) +
    tile(28, 81, accent)
  );
}
function printer(paid: boolean) {
  return (
    contract(35, 13) +
    beam(40, 26, 16, 22) +
    beam(40, 27, 2, 37, 'dark') +
    beam(33, 5, 18, 39, 'white') +
    (paid ? place(-13, 8, beam(26, 12, 3, 25, 'hot')) : '')
  );
}
function weights(n: number, active: boolean) {
  return tray(30) + repeat(n, (i) => slab(19, 14, 5 + 16 * i, active ? 'hot' : 'white'));
}
function state(f: Frame) {
  const s = f.contracts[0].state;
  const p = s.proposals[s.last_id];
  return {
    status: String(p.status),
    yes: Number(s.yes[p.id]),
    needed: Number(p.threshold.absolute_count.weight),
    amount: Number(p.msgs[0].bank.send.amount[0].amount),
    weights: s.weights as Record<string, number>,
    treasury: Number(f.values['Shared account']),
    printer: Number(f.values.Printer),
  };
}
export function multisig(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const recorder = new Recorder(chain, bundle);
  const payment = { ...bundle.scenario.parameters!.amount, label: 'Payment', unit: 'uwork' };
  const [fund] = recorder.run().frames;
  const balance = Number(fund.values['Shared account']);
  const title = 'CW3 treasury and printer',
    approval = 'Votes required for a payment',
    retry = 'Treasury balance and payment retry';
  return {
    'cw3-treasury': {
      title,
      controls: { order: { ...payment, value: balance } },
      run({ order }) {
        const { frames } = recorder.run({ amount: order });
        const r = state(frames[4]);
        const ok = frames[4].tx.ok;
        return picture(
          title,
          314,
          ok
            ? `Alice and Bob approve ${r.amount} uwork. The printer receives ${r.printer}, leaving ${r.treasury} in the treasury.`
            : `Alice and Bob approve ${r.amount} uwork. The treasury has only ${r.treasury}, so the bank cannot pay the printer.`,
          lattice(28, 100, 15, 18) +
            wire([
              [62, 108],
              [220, 199],
              [62, 275],
            ]) +
            conveyor([220, 199], [411, 199], 13) +
            place(62, 108, weights(r.weights.alice, true)) +
            place(62, 275, weights(r.weights.bob, true)) +
            place(220, 199, safe(ok)) +
            place(411, 199, printer(ok)) +
            label(62, 45, 'Alice · ' + r.weights.alice) +
            label(62, 190, 'Bob · ' + r.weights.bob) +
            label(220, 33, 'At approval', ink, 16) +
            label(220, 58, balance + ' in treasury', dim, 14) +
            label(411, 78, 'Printer') +
            label(411, 104, r.printer + ' paid', accent, 16) +
            label(220, 267, r.yes + ' of ' + r.needed + ' required') +
            label(220, 292, ok ? 'Payment sent' : 'Insufficient funds', accent, 16) +
            shipment(
              [
                [62, 108],
                [220, 199],
              ],
              0,
              0.23,
              slab(12, 5, 0, 'hot'),
            ) +
            shipment(
              [
                [62, 275],
                [220, 199],
              ],
              0.23,
              0.46,
              slab(12, 10, 0, 'hot'),
            ) +
            shipment([[220, 199], [315, 199], ok ? [411, 199] : [220, 199]], 0.46, 1),
          [
            ['Requested', r.amount],
            ['Yes weight', r.yes],
            ['Required', r.needed],
            ['Starting treasury', balance],
            ['Treasury after request', r.treasury],
            ['Printer', r.printer],
            ['Proposal', r.status],
          ],
        );
      },
    },
    'cw3-votes': {
      title: approval,
      controls: {
        vote: choose(
          'Approval stage',
          ['Alice proposes', 'Try to pay', 'Bob votes yes', 'Pay printer'],
          1,
        ),
      },
      run({ vote }) {
        const f = recorder.run({ amount: balance }).frames[vote + 1];
        const r = state(f);
        const allowed = r.status !== 'open';
        const result = f.tx.error
          ? 'Execution blocked'
          : r.status === 'open'
            ? 'Awaiting votes'
            : r.status === 'passed'
              ? 'Ready for execution'
              : 'Paid';
        return picture(
          approval,
          274,
          `The yes votes carry weight ${r.yes}. Approval requires ${r.needed}. ${f.tx.error ? 'Carol tries to execute it too soon.' : 'Its status is ' + r.status + '.'} The printer has ${r.printer} uwork.`,
          wire([
            [64, 156],
            [400, 156],
          ]) +
            place(64, 156, weights(r.weights.alice, true)) +
            place(168, 156, weights(r.weights.bob, vote >= 2)) +
            place(277, 156, gate(allowed, !f.tx.ok)) +
            place(400, 156, printer(r.printer > 0)) +
            label(64, 54, 'Alice') +
            label(168, 54, 'Bob') +
            label(277, 54, 'Threshold') +
            label(400, 54, 'Printer') +
            label(64, 205, '+' + r.weights.alice, accent, 16) +
            label(
              168,
              205,
              vote >= 2 ? '+' + r.weights.bob : 'No ballot',
              vote >= 2 ? accent : dim,
              15,
            ) +
            label(277, 205, r.yes + ' / ' + r.needed, ink, 16) +
            label(400, 205, r.printer + ' uwork', ink, 15) +
            label(240, 251, result, accent, 17) +
            shipment(
              [[vote >= 2 ? 168 : 64, 156], [277, 156], vote === 3 ? [400, 156] : [277, 156]],
              0,
              1,
              vote === 3 ? coin(11) : slab(13, 5, 0, 'hot'),
            ),
          [
            ['Payment', r.amount],
            ['Alice’s weight', r.weights.alice],
            ['Bob’s weight', r.weights.bob],
            ['Yes weight', r.yes],
            ['Required', r.needed],
            ['Proposal', r.status],
            ['Execution', f.tx.error ?? result],
            ['Printer', r.printer],
          ],
        );
      },
    },
    'cw3-payment': {
      title: retry,
      controls: { payment, stage: choose('Bank transfer', ['Execute', 'Deposit', 'Retry']) },
      run({ payment: amount, stage }) {
        const frames = recorder.run({ amount }).frames;
        const before = state(frames[3]),
          first = state(frames[4]),
          r = state(frames[4 + stage]);
        const deposit = Number(frames[5].tx.funds[0].amount);
        const funded = stage > 0;
        const paid = r.printer > 0;
        const height = (n: number) => n * 4;
        const pile = (n: number, hot = false) =>
          tray(38) + place(0, -5, layers(26, height(n), hot ? 'hot' : 'white', 8));
        const status =
          stage === 1
            ? 'Bob deposits ' + deposit
            : stage === 2 && first.printer
              ? 'Already executed'
              : paid
                ? 'Payment sent'
                : 'Bank rejected payment';
        return picture(
          retry,
          297,
          stage === 1
            ? `Bob adds ${deposit} uwork. The proposal is ${r.status}.`
            : stage === 2 && first.printer
              ? 'The first payment succeeded. CW3 rejects another execution of the same proposal.'
              : paid
                ? `The bank pays the printer ${r.printer} uwork. CW3 records the payment as executed.`
                : `The bank cannot send ${r.amount} from a balance of ${before.treasury}. The approval still stands.`,
          label(77, 31, 'Treasury') +
            label(240, 31, 'Payment') +
            label(403, 31, 'Printer') +
            conveyor([77, 187], [403, 187], 13) +
            place(77, 187, pile(r.treasury, true)) +
            place(403, 187, pile(r.printer)) +
            place(240, 187, gate(stage !== 1 && frames[4 + stage].tx.ok, !frames[4 + stage].tx.ok)) +
            label(240, 78, r.amount + ' uwork', accent, 16) +
            path('M27,110V183M453,110V183', rule) +
            label(77, 235, fmt(r.treasury), accent, 17) +
            label(240, 235, r.status, ink, 16) +
            label(403, 235, fmt(r.printer), ink, 17) +
            label(240, 275, status, accent, 16) +
            (stage === 1
              ? shipment([
                  [168, 114],
                  [77, 187],
                ])
              : shipment([[77, 187], [240, 187], frames[4 + stage].tx.ok ? [403, 187] : [77, 187]])),
          [
            ['Payment', before.amount, r.amount],
            ['Bob’s deposit', '', funded ? deposit : 'None'],
            ['Treasury', before.treasury, r.treasury],
            ['Printer', before.printer, r.printer],
            ['Proposal', before.status, r.status],
            ['Result', '', status],
          ],
          ['Record', 'Approved', 'Now'],
        );
      },
    },
  };
}
