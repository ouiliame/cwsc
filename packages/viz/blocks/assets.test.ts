import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { Chain } from '../../engine';
import { load } from '../catalog';
import { settings, type Panel } from './experiment';
import { liquidHub } from './liquid-hub';
import { nftEscrow } from './nft-escrow';
import { linearStream } from './linear-stream';
import { cw20 } from './cw20';
import { atomicSwap } from './atomic-swap';

const root = resolve(import.meta.dir, '../../..');
const port = (name: string) => load(root, resolve(root, 'contracts/ports/classics', name, 'scenario.json'));
async function release(name: string) {
  const bundle = load(root, resolve(root, 'packages/viz/scenarios', name + '.scenario.json'));
  const dir = resolve(root, 'packages/cwsimulate/dist');
  const wasm = await import(resolve(dir, 'cwsimulate.js'));
  expect(wasm.registerExample(readFileSync(resolve(dir, 'artifacts', name + '.wasm')), name)).toBe(
    bundle.sources[0],
  );
  return { chain: new wasm.Chain(), bundle };
}
// The browser fills existing prerendered cells by index on every update.
const shapes = new WeakMap<Panel, number[]>();
function run(panel: Panel, values: Record<string, number> = {}) {
  const p = panel.run(settings(panel, values));
  const dimensions = [p.head.length, ...p.rows.map((r) => r.length)];
  if (!shapes.has(panel)) shapes.set(panel, dimensions);
  expect(dimensions).toEqual(shapes.get(panel)!);
  expect(p.svg).not.toMatch(/NaN|undefined|Infinity/);
  expect(p.rows.every((r) => r.length === p.head.length)).toBe(true);
  return Object.fromEntries(p.rows.map(([name, ...cells]) => [name, cells.at(-1)!]));
}
test('Rewards change issue price. Transfers preserve supply and claims release at the recorded height', () => {
  const panels = liquidHub(new Chain(), port('hub'));
  for (const reward of [0, 1000, 25000, 50000, 0]) {
    const r = run(panels['hub-tower'], { reward });
    expect(+r['Second holder (BOND)']).toBe(Math.floor(12345 ** 2 / (12345 + reward)));
    expect(run(panels['hub-rate'], { reward })['New BOND']).toBe(r['Second holder (BOND)']);
  }
  for (const amount of [0, 10000, 40000, 1000000, 1100000]) {
    const r = run(panels['hub-transfer'], { amount });
    expect(+r['New holder']).toBe(amount <= 1000000 ? amount : 0);
    expect(+r['BOND supply']).toBe(+r['First holder'] + +r['New holder']);
    expect(r['Backing (uluna)']).toBe('1025000');
  }
  for (const amount of [10000, 40000, 67000, 100000])
    for (const atRelease of [0, 1]) {
      const r = run(panels['hub-delay'], { amount, atRelease });
      expect(+r['Request height']).toBe(+r['Release height'] - 1 + atRelease);
      expect(+r['Supply after (BOND)']).toBe(1000000 - amount);
      expect(+r['Pending (uluna)']).toBe(((amount * 1025) / 1000) * (1 - atRelease));
      expect(+r['Paid (uluna)']).toBe(((amount * 1025) / 1000) * atRelease);
    }
});
test('NFT escrow holds across a failed purchase and charges on the full bid', () => {
  const panels = nftEscrow(new Chain(), port('market'));
  for (const stage of [0, 1, 2]) {
    const r = run(panels['nft-custody'], { stage });
    expect(r['Certificate 1']).toBe(stage ? 'Escrow' : 'Seller');
    expect(r['Seller (earth)']).toBe('1000');
    if (stage === 2) expect(r['Seller bid']).toContain('Seller cannot buy');
  }
  for (const bid of [400, 999, 1000, 1001, 1199, 1500, 999])
    for (const id of ['nft-sale', 'nft-fee']) {
      const r = run(panels[id], { bid }),
        paid = bid >= 1000 ? bid : 0;
      expect(r['Certificate 1']).toBe(paid ? 'Buyer' : 'Escrow');
      expect(+r['Buyer (earth)']).toBe(1500 - paid);
      expect(+r['Seller proceeds']).toBe(Math.floor((paid * 98) / 100));
      expect(+r['Fees (earth)']).toBe(paid - Number(r['Seller proceeds']));
    }
  for (const sold of [1, 0])
    expect(run(panels['nft-withdraw'], { sold })['Certificate 1']).toBe(sold ? 'Buyer' : 'Seller');
});
test('Only accrued coins can leave a stream. Repeated calls do not double pay', () => {
  const panels = linearStream(new Chain(), port('stream'));
  for (const hours of [0, 1, 24, 48, 84, 167, 168]) {
    const earned = Math.floor((hours * 100000000) / 168);
    expect(+run(panels['stream-days'], { hours }).Recipient).toBe(earned);
    for (const amount of [0, 10000000, 50000000, 100000000]) {
      const r = run(panels['stream-earned'], { hours, amount });
      expect(+r.Recipient).toBe(amount <= earned ? amount : 0);
      expect(+r['Available now']).toBe(earned - Number(r.Recipient));
      expect(+r['Stream balance'] + Number(r.Recipient)).toBe(100000000);
    }
  }
  for (const observer of [0, 1])
    for (const repeat of [0, 1]) {
      const r = run(panels['stream-caller'], { observer, repeat });
      expect(r.Observer).toBe('0');
      expect(r.Recipient).toBe('28571428');
      if (repeat) expect(r['Second call']).toContain('Invalid withdrawal');
    }
});
test('Release AtomicSwap checks coin, depositor, caller and single payment', async () => {
  const { chain, bundle } = await release('atomic-swap');
  const panels = atomicSwap(chain, bundle);
  for (const amount of [1, 37, 99, 100])
    for (const wrong of [0, 1]) {
      const r = run(panels['atomic-deposit'], { amount, wrong });
      expect(+r.Contract).toBe(wrong ? 0 : amount);
      expect(+r.Alice).toBe(wrong ? 100 : 100 - amount);
      expect(r.Depositor).toBe(wrong ? 'Empty' : 'alice');
      expect(r['Deposit result']).toBe(wrong ? 'InvalidDenom' : 'Accepted');
      expect(+run(panels['atomic-safe'], { amount, release: wrong }).Alice).toBe(wrong ? 100 : 100 - amount);
    }
  for (const caller of [0, 1, 2]) {
    const r = run(panels['atomic-refund'], { caller });
    expect(+r.Owner).toBe(0);
    expect(+r.Alice).toBe(caller ? 100 : 63);
    expect(r['First request']).toBe(caller ? 'Refunded' : 'Unauthorized');
    if (caller === 2) expect(r['Second request']).toBe('NoDeposit');
  }
});
test('Release CW20 transfers conserve supply and a failed burn preserves issuance', async () => {
  const { chain, bundle } = await release('cw20');
  const panels = cw20(chain, bundle);
  for (const amount of [1, 14, 15, 16, 45, 100]) {
    expect(+run(panels['cw20-ledger'], { amount }).Bob).toBe(amount);
    const r = run(panels['cw20-transfer'], { amount });
    expect(+r.Alice).toBe(100 - amount);
    expect(+r.Carol).toBe(amount < 15 ? 0 : 15);
    expect(+r.Bob + Number(r.Carol)).toBe(amount);
    expect(+r['Total supply']).toBe(100);
  }
  for (const mint of [1, 20, 99, 100])
    for (const burn of [0, 1, mint, mint + 1, 120]) {
      const r = run(panels['cw20-supply'], { mint, burn });
      expect(+r.Bob).toBe(burn > mint ? mint : mint - burn);
      expect(+r.Supply).toBe(100 + Number(r.Bob));
    }
});
