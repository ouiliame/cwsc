import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { Chain } from '../../engine';
import { load } from '../catalog';
import { liquidity, pools, router, readInputs } from './astroport';
import { figure } from './figures';
const root = resolve(import.meta.dir, '../../..');
const port = resolve(root, 'contracts/ports/amm/astroport');
const bundle = load(root, port + '/scenario.json');

test('offers match the actual pool queries and settlements across amplification settings', () => {
  const chain = new Chain();
  const run = pools(chain, bundle);
  for (const amp of [0, 1, 20, 100, 200]) {
    for (const offer of ['0', '1', '10000', '400000', '990000', '1000000']) {
      const r = run(offer, amp, true);
      // One unit rounds to zero gross in XYK. The spread guard rejects
      // execution even though the simulation query can return that quote.
      if (!amp && offer === '1') {
        expect(r.error).toBe('MaxSpreadAssertion');
        expect(r.after).toEqual(r.before);
        expect(r.paid).toBeNull();
        continue;
      }
      expect(r.error).toBeUndefined();
      expect(r.feeRate).toBe(amp ? '0.0005' : '0.003');
      const actual = chain.query('contract1', { pool: {} }).data.assets;
      expect([r.after.a, r.after.b]).toEqual(actual.map((v: { amount: string }) => v.amount));
      expect(BigInt(r.before.b) - BigInt(r.after.b)).toBe(BigInt(r.output));
      if (offer === '0') {
        expect(r.before).toEqual(r.after);
        expect(r.paid).toBeNull();
        continue;
      }
      const attributes = chain.transactions.at(-1)!.events.flatMap((e) => e.attributes);
      expect(attributes.find((a) => a.key === 'commission_amount')?.value).toBe(r.fee);
      if (offer === '1000000') expect(r.curve.at(-1)).toEqual(r.output);
      if (!amp) {
        const f = figure('reserves', { kind: 'reserves', xyk: r });
        expect(f.svg).toContain(Number(actual[1].amount).toLocaleString('en-US'));
        expect(f.rows.at(-1)!.at(-1)).toEqual(Number(r.fee).toLocaleString('en-US'));
      }
    }
  }
  for (const n of ['1000001', '1000000000000000000000000000000']) {
    const r = run(n);
    expect(r.error).toBeTruthy();
    expect(r.after).toEqual(r.before);
    expect(r.paid).toBeNull();
    expect(() => figure('reserves', { kind: 'reserves', xyk: r })).toThrow();
  }
  expect(run('10000').output).toBe('9871');
}, 60000);

test('the exact minimum commits, a one-unit shortfall restores both pools and both accounts', () => {
  const chain = new Chain(),
    run = router(chain, bundle);
  for (const offer of [1000, 10000, 56000, 100000]) {
    const trial = run(offer, 0);
    const quote = chain.transactions.at(-1)!;
    expect(JSON.parse(atob(quote.data)).return_amount).toBe(trial.payout);
    expect(trial.received).toEqual(trial.after['Bob (uccc)']!);
    const pass = run(offer, Number(trial.payout));
    expect(pass.ok).toBeTrue();
    const fail = run(offer, Number(trial.payout) + 1);
    expect(fail.ok).toBeFalse();
    expect(fail.after).toEqual(fail.before);
    expect(fail.bridge).toBe(pass.bridge);
    expect(fail.payout).toBe(pass.payout);
    expect(figure('route', fail, 6).svg).toContain('Both swaps reversed');
    expect(figure('route', pass, 6).svg).toContain('Payment confirmed');
  }
}, 60000);

test('LP claims and reward balances come from share, pending_rewards and a real claim', () => {
  const chain = new Chain(),
    run = liquidity(chain, load(root, port + '/rewards.scenario.json'));
  for (const deposit of [100000, 500000, 1000000]) {
    for (const [trades, blocks] of [
      [0, 0],
      [1, 1],
      [3, 12],
      [8, 40],
    ]) {
      const r = run({ deposit, trades, blocks });
      expect(r.staked).toBe(r.minted);
      expect(r.last.height - r.first.height).toBe(blocks);
      const amounts = chain.query('contract1', { share: { amount: r.minted } }).data;
      expect([r.after.a, r.after.b]).toEqual(amounts.map((x: { amount: string }) => x.amount));
      expect(r.after.b).toEqual(r.before.b);
      if (trades) expect(BigInt(r.after.a)).toBeGreaterThan(BigInt(r.before.a));
      const claim = chain.execute(
        'alice',
        'contract4',
        { claim_rewards: { lp_tokens: ['contract2'] } },
        [],
      );
      expect(claim.ok).toBeTrue();
      const wallet = chain.accounts.find((a) => a.address === 'alice')!;
      expect(wallet.balances.find((c) => c.denom === 'ureward')?.amount ?? '0').toEqual(r.rewards);
    }
  }
}, 60000);

test('URL inputs respect the same ranges and steps as the controls', () => {
  const params = new URLSearchParams('size=0&amp=200&order=1e30&minimum=-1&step=1.5');
  expect(readInputs('curves', params)).toEqual({ size: 0, amp: 200 });
  expect(readInputs('reserves', params).order).toBe(400000);
  expect(readInputs('route', params, { minimum: 9867 })).toEqual({ minimum: 9867, step: 0 });
});
