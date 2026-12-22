import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { Chain } from '../../engine';
import * as wasm from '../../cwsimulate';
import { load } from '../catalog';
import { settings, type Panel } from './experiment';
import { workshop } from './dao-dao';
import { routeMarket, deposits, spread } from './terraswap';
import { mirror } from './mirror';
import { multisig } from './cw3';

const root = resolve(import.meta.dir, '../../..');
const port = (name: string) => load(root, resolve(root, 'contracts/ports', name, 'scenario.json'));
function run(panel: Panel, values: Record<string, number>) {
  const picture = panel.run(settings(panel, values));
  expect(picture.svg).not.toMatch(/NaN|undefined|Infinity/);
  expect(picture.svg).toContain('data-journey');
  for (const row of picture.rows) expect(row).toHaveLength(picture.head.length);
  return Object.fromEntries(picture.rows.map(([k, ...v]) => [k, v.at(-1)!]));
}

test('Workshop branches preserve the opening block, eligibility and rollback policy', () => {
  const session = JSON.parse(
    readFileSync(resolve(root, 'contracts/ports/dao-dao/dao-dao.cwfiddle.json'), 'utf8'),
  );
  const chain = Chain.importJSON(session.chains[0].log);
  const panels = workshop(chain);
  for (const replace of [1, 0, 1]) {
    const m = run(panels['dao-members'], { replace });
    expect(m.Total).toBe(replace ? '6' : '3');
    expect(m['Proposal weight']).toBe('3');
    expect(m.Carol).toBe(replace ? '5' : '0');
    expect(chain.block.height).toBe(101);
  }
  for (const sender of [0, 2, 1]) {
    const vote = run(panels['dao-ballot'], { sender });
    expect(vote['Yes weight']).toBe(['2', '1', '0'][sender]);
    expect(vote.Ballot).toBe(sender === 2 ? 'No voting power' : 'Counted');
    expect(chain.block.height).toBe(102);
    expect(run(panels['dao-chamber'], { voter: sender })['Meeting day']).toBe(
      sender === 0 ? 'Tuesday' : 'Unset',
    );
  }
  for (const batch of [1, 0, 1]) {
    const r = run(panels['dao-execute'], { batch });
    expect(r.Meeting).toBe('Tuesday');
    expect(r['Attempted write']).toBe(batch ? 'Monday' : 'Tuesday');
    expect(r.Result).toBe(batch ? 'Missing key' : 'Saved');
    expect(r[batch ? 'Proposal 4' : 'Proposal 2']).toBe(batch ? 'passed' : 'executed');
  }
}, 60000);

test('TerraSwap Wasm applies both spread limits to the same starting pool', () => {
  const bundle = load(root, resolve(root, 'packages/viz/scenarios/terraswap.scenario.json'));
  bundle.scenario.wasm!.forEach((id, i) => {
    const bytes = readFileSync(resolve(root, 'packages/cwsimulate/artifacts', id + '.wasm'));
    expect(wasm.registerExample(bytes, id)).toBe(bundle.sources[i]);
  });
  const p = spread(new wasm.Chain(), bundle)['terra-spread'];
  for (const trade of [1000, 25000, 50000, 1000]) {
    const r = p.run({ trade });
    expect(r.rows.at(-1)).toEqual(['Result', 'Rejected', 'Paid']);
    const [a, b, x, y] = r.rows.slice(1, 5).map((row) => Number(row[2]));
    expect(x + a).toBe(180000);
    expect(y + b).toBe(400000);
    expect(a).toBe(80000 - trade);
    expect(r.rows[1][1]).toBe('80000');
    expect(r.rows[2][1]).toBe('0');
  }
}, 60000);

test('TerraSwap refunds excess B at the tolerance boundary and rolls back below it', () => {
  const p = deposits(new Chain(), port('amm/terraswap'))['terra-deposit'];
  for (const [amount, tolerance, pass] of [
    [10000, 0, true],
    [20000, 50, true],
    [20000, 49, false],
    [30000, 66, false],
    [30000, 67, true],
  ] as const) {
    const r = run(p, { amount, tolerance });
    expect(r.A).toBe(pass ? '10000' : '0');
    expect(r.B).toBe(r.A);
    expect(r['Shares issued']).toBe(r.B);
    expect(Number(r['Bob keeps in B']) + Number(r.B)).toBe(amount);
  }
}, 60000);

test('TerraSwap checks the increase in Bob’s balance and restores all accounts on a shortfall', () => {
  const p = routeMarket(new Chain(), port('amm/terraswap'));
  for (const offer of [1000, 12000, 100000]) {
    const r = run(p['terra-locks'], { offer });
    expect(r['Router to second pool']).toBe(r['First pool to router']);
    expect(r['Carol to router']).toBe(offer.toLocaleString('en-US') + ' A');
  }
  const limit = p['terra-minimum'];
  for (const minimum of [982, 992, 993, 1002]) {
    const r = limit.run({ minimum });
    expect(r.rows.at(-1)![2]).toBe(minimum > 992 ? 'Rolled back' : 'Committed');
    expect(r.rows.find((r) => r[0] === 'Bob (C)')![2]).toBe(minimum > 992 ? '10,000' : '10,992');
    if (minimum > 992) for (const [, a, b] of r.rows.slice(0, 7)) expect(a).toBe(b);
  }
}, 60000);

test('Mirror checks the ratio, burns SYN, then removes an empty position', () => {
  const p = mirror(new Chain(), port('classics/mirror'));
  for (const deposit of [100000, 340000, 1000000]) {
    const r = run(p['mirror-press'], { deposit });
    expect(r['Debt in SYN']).toBe(r['Alice’s SYN']);
    expect(r.Locked).toBe(deposit.toLocaleString('en-US'));
  }
  for (const ratio of [100, 149, 150, 151, 200, 300]) {
    const r = run(p['mirror-ratio'], { ratio });
    expect(r['Locked uusd']).toBe(ratio < 150 ? '0' : '1,000,000');
    expect(r['Debt in SYN']).toBe(ratio < 150 ? 'No position' : r['SYN supply']);
  }
  for (const burn of [0, 1, 333333, 666665, 666666, 0]) {
    const r = run(p['mirror-burn'], { burn });
    expect(r['SYN supply']).toBe((666666 - burn).toLocaleString('en-US'));
    expect(r['Locked uusd']).toBe(burn === 666666 ? '0' : '1,000,000');
    expect(r['Debt in SYN']).toBe(burn === 666666 ? 'No position' : r['SYN supply']);
  }
}, 60000);

test('CW3 approval and bank settlement are separate, retries pay exactly once', () => {
  const p = multisig(new Chain(), port('classics/cw3'));
  for (const vote of [0, 1, 2, 3]) {
    const r = run(p['cw3-votes'], { vote });
    expect(r.Proposal).toBe(['open', 'open', 'passed', 'executed'][vote]);
    expect(r['Yes weight']).toBe(vote < 2 ? '1' : '3');
    expect(r.Printer).toBe(vote === 3 ? '12' : '0');
  }
  for (const payment of [4, 12, 13, 20, 15]) {
    const r = run(p['cw3-treasury'], { order: payment });
    expect(r.Printer).toBe(payment > 12 ? '0' : String(payment));
    for (const stage of [0, 1, 2]) {
      const result = run(p['cw3-payment'], { payment, stage });
      const paid = stage === 2 || payment <= 12;
      expect(result.Printer).toBe(paid ? String(payment) : '0');
      expect(result.Proposal).toBe(paid ? 'executed' : 'passed');
      expect(Number(result.Treasury) + Number(result.Printer)).toBe(stage === 0 ? 12 : 20);
    }
  }
  expect(settings(p['cw3-payment'], { stage: 1.1, payment: 999 })).toEqual({ stage: 0, payment: 15 });
}, 60000);
