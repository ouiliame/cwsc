import type { Engine } from '../index';
import type { Transaction } from '../../engine/api';
import { checked, choose, journey, picture, query, type Panel } from './experiment';
import {
  accent,
  beam,
  contract,
  dim,
  gate,
  ink,
  label,
  path,
  place,
  repeat,
  rule,
  slab,
  stack,
  tray,
  wire,
} from './grid';

const members = ['Alice', 'Bob', 'Carol'];
const ballot = choose('Yes ballot', members);
function box() {
  return (
    contract(39, 17) +
    slab(31, 26, 26, 'white') +
    slab(33, 4, 52) +
    beam(28, 6, 1, 56, 'dark') +
    beam(20, 2, 14, 57, 'hot')
  );
}
function calendar(day: string) {
  return (
    tray(39) +
    beam(38, 22, 36, 4) +
    beam(41, 25, 6, 40, 'hot') +
    [-12, 12].map((x) => place(x, x / Math.sqrt(3), slab(4, 9, 44, 'white'))).join('') +
    `<g transform="translate(-11 -16) skewY(30)">${label(0, 0, day === 'Unset' ? '?' : day.slice(0, 3), ink, 14)}</g>`
  );
}
function seats(power: number, active: boolean) {
  return tray(26) + repeat(power, (i) => slab(18, 7, 5 + i * 9, active ? 'hot' : 'white'));
}
function chamber(voter: number, weights: number[], yes: number, day: string, status: string) {
  const x = [64, 172, 280];
  const through = day !== 'Unset';
  const outcome = through ? 'Meeting set' : status === 'open' ? 'Vote still open' : status;
  return (
    path('M28,146H316M46,152H298M64,158H280', rule) +
    x
      .map(
        (u, i) =>
          wire([
            [u, 108],
            [u, 166],
            [172, 220],
          ]) +
          place(u, 108, seats(weights[i], i === voter)) +
          label(u, 28, members[i], i === voter ? accent : ink, 15) +
          label(u, 50, 'Weight ' + weights[i], dim),
      )
      .join('') +
    wire([
      [172, 220],
      [414, 220],
    ]) +
    place(172, 220, box()) +
    place(292, 220, gate(through, !through)) +
    place(414, 220, calendar(day)) +
    label(414, 103, 'Meeting day', dim) +
    label(414, 126, day, accent, 16) +
    label(159, 264, yes + ' yes', ink, 16) +
    label(308, 264, outcome, accent) +
    label(64, 209, members[voter], accent, 15) +
    label(64, 231, 'votes yes') +
    journey([
      [x[voter], 108],
      [x[voter], 166],
      [172, 220],
      ...(through
        ? [
            [292, 220],
            [414, 220],
          ]
        : [
            [172, 220],
            [x[voter], 166],
          ]),
    ] as [number, number][])
  );
}

export function workshop(chain: Engine & { transactions: Transaction[] }): Record<string, Panel> {
  // A new transaction truncates the chain's future. Retain the original
  // commands so that a different ballot never inherits a previous branch.
  const history = chain.transactions;
  const tx = (id: number) => history.find((t) => t.id === id)!;
  const replay = (id: number) => {
    const t = tx(id);
    return chain.execute(t.sender, t.address, t.msg, t.funds);
  };
  const proposal = (proposal_id: number) =>
    query(chain, tx(3).address, { proposal: { proposal_id } }).proposal;
  const meeting = () => query(chain, tx(1).address, { get_item: { key: 'meeting' } }).item ?? 'Unset';
  const power = (height?: number) =>
    members.map((name) =>
      Number(
        query(chain, tx(1).address, {
          voting_power_at_height: { address: name.toLowerCase(), ...(height ? { height } : {}) },
        }).power,
      ),
    );
  const start = (replace = true) => {
    chain.restore(tx(6).position);
    if (replace) checked(replay(7));
    return proposal(2);
  };
  function vote(voter: number) {
    const opening = start();
    chain.advanceBlock();
    const name = members[voter];
    const openingPower = power(opening.start_height);
    const now = power();
    const result = chain.execute(name.toLowerCase(), tx(10).address, tx(10).msg, []);
    const p = proposal(2);
    return { name, openingPower, now, result, p, yes: Number(p.votes.yes) };
  }
  const hall = 'Workshop meeting proposal';
  const snapshot = 'Member weights at the opening block';
  const ballots = 'Yes ballots for Tuesday';
  const execution = 'Proposal execution and rollback';
  return {
    'dao-chamber': {
      title: hall,
      controls: { voter: ballot },
      run({ voter }) {
        const { name, openingPower, yes, p, result } = vote(voter);
        if (p.status === 'passed') checked(replay(12));
        const day = meeting();
        return picture(
          hall,
          290,
          result.ok
            ? `${name} casts a yes vote with weight ${yes}. ${day === 'Unset' ? 'The proposal stays open.' : 'She executes the proposal and sets the meeting for ' + day + '.'}`
            : `${name} had no voting power when the proposal opened. The meeting day is still unset.`,
          chamber(voter, openingPower, yes, day, p.status),
          [
            ...members.map((m, i) => [m + ' at opening', openingPower[i]]),
            ['Voter', name],
            ['Yes weight', yes],
            ['Status', proposal(2).status],
            ['Meeting day', day],
          ],
        );
      },
    },
    'dao-members': {
      title: snapshot,
      controls: {
        replace: choose('Membership change', ['Keep Alice', 'Replace Alice with Carol'], 1),
        current: choose('Member lookup', ['Opening block', 'Current list'], 1),
      },
      run({ replace, current }) {
        const p = start(!!replace);
        const old = power(p.start_height),
          live = power();
        const total = query(chain, tx(1).address, { total_power_at_height: {} }).power;
        const panels = [old, live]
          .map((list, j) => {
            const x = 122 + j * 236;
            return (
              label(
                x,
                30,
                j ? 'Current list' : 'Block ' + p.start_height,
                j === current ? accent : ink,
                16,
              ) +
              (j === current
                ? place(x, 43, path('M-66,0H66', accent, 'none', 'stroke-width="2"'))
                : '') +
              list
                .map((w, i) => {
                  const u = x + (i - 1) * 70;
                  return (
                    place(u, 150, seats(w, j === current)) +
                    label(u, 193, members[i]) +
                    label(u, 216, String(w), ink, 16)
                  );
                })
                .join('') +
              label(x, 254, 'Total ' + (j ? total : p.total_power), j === current ? accent : ink, 16)
            );
          })
          .join('');
        return picture(
          snapshot,
          322,
          `The selected list has weight ${current ? total : p.total_power}. The Tuesday proposal keeps the opening weight of ${p.total_power}.`,
          panels +
            path('M240,22V264M36,272H444', rule) +
            label(240, 301, 'Tuesday ballot · ' + p.total_power + ' eligible', accent, 16) +
            (current ? live : old)
              .map((w, i) => {
                const x = 122 + 236 * current + (i - 1) * 70;
                return w
                  ? journey([
                      [x, 63],
                      [x, 146 - w * 10],
                    ])
                  : '';
              })
              .join(''),
          [
            ...members.map((m, i) => [m, old[i], live[i]]),
            ['Total', p.total_power, total],
            ['Proposal weight', p.total_power, p.total_power],
          ],
          ['Member', 'Opening', 'Current'],
        );
      },
    },
    'dao-ballot': {
      title: ballots,
      controls: { sender: choose('Yes ballot', members, 2) },
      run({ sender }) {
        const { name, openingPower, now, result, p, yes } = vote(sender);
        const ok = result.ok;
        return picture(
          ballots,
          264,
          `${name} has weight ${now[sender]} now. At block ${p.start_height}, ${name} had weight ${openingPower[sender]}. ${ok ? 'The ballot counts.' : 'The contract rejects the ballot.'}`,
          label(80, 32, name + ' now', ink, 15) +
            label(240, 32, 'Block ' + p.start_height, ink, 15) +
            label(400, 32, 'Yes weight', ink, 15) +
            wire([
              [80, 146],
              [400, 146],
            ]) +
            place(80, 146, seats(now[sender], false)) +
            place(240, 146, seats(openingPower[sender], true)) +
            place(320, 146, gate(ok, !ok)) +
            place(400, 146, tray(33) + place(0, -5, stack(23, yes * 25, 'hot', 25))) +
            [now[sender], openingPower[sender], yes]
              .map((w, i) => label(80 + i * 160, 204, String(w), i ? accent : ink, 19))
              .join('') +
            label(240, 242, ok ? 'Ballot counted · ' + p.status : result.error!, accent, 16) +
            journey([[80, 146], [240, 146], [320, 146], ok ? [400, 146] : [240, 146]]),
          [
            ['Voter', name],
            ['Current weight', now[sender]],
            ['Opening weight', openingPower[sender]],
            ['Yes weight', yes],
            ['Proposal', p.status],
            ['Ballot', result.error ?? 'Counted'],
          ],
        );
      },
    },
    'dao-execute': {
      title: execution,
      controls: { batch: choose('Instructions', ['Set Tuesday', 'Set Monday and remove key'], 1) },
      run({ batch }) {
        start();
        chain.advanceBlock();
        // The two executions share the same block. Include the intervening
        // proposals so the batch receives its original ID and voting power.
        for (const id of [9, 10, 11, ...(batch ? [12, 13, 14, 15, 16] : [])]) {
          const result = replay(id);
          if (result.error !== tx(id).error) throw Error('Workshop history diverged at ' + id);
        }
        const action = batch ? 17 : 12;
        const id = tx(action).msg.execute.proposal_id;
        const before = meeting(),
          prior = proposal(id).status;
        const result = replay(action);
        const attempt = result.trace.find((s) => s.handler === 'set_item' && s.locals.value)!.locals
          .value;
        const after = meeting(),
          status = proposal(id).status;
        return picture(
          execution,
          268,
          result.ok
            ? `The core saves ${after} and proposal ${id} is ${status}.`
            : `The core writes ${attempt}, then fails to remove a missing key. The meeting returns to ${after}. Proposal ${id} stays ${status}.`,
          wire([
            [66, 150],
            [410, 150],
          ]) +
            place(66, 150, calendar(before)) +
            place(202, 150, calendar(attempt)) +
            place(301, 150, gate(result.ok, !result.ok)) +
            place(410, 150, calendar(after)) +
            label(66, 42, 'Before') +
            label(202, 42, 'Write') +
            label(410, 42, 'Saved') +
            [before, attempt, after]
              .map((d, i) => label([66, 202, 410][i], 201, d, i === 2 ? accent : ink, 16))
              .join('') +
            label(301, 75, result.error ?? 'Save', accent) +
            (result.ok ? '' : path('M169,195H235', accent, 'none', 'stroke-width="1.6"')) +
            label(240, 244, 'Proposal ' + id + ' · ' + status, accent, 16) +
            journey([
              [66, 150],
              [202, 150],
              [301, 150],
              ...(result.ok
                ? [[410, 150]]
                : [
                    [202, 150],
                    [66, 150],
                  ]),
            ] as [number, number][]),
          [
            ['Meeting', before, after],
            ['Proposal ' + id, prior, status],
            ['Attempted write', '', attempt],
            ['Result', '', result.error ?? 'Saved'],
          ],
          ['Record', 'Before', 'After'],
        );
      },
    },
  };
}
