// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { Chain } from '../../../../packages/engine';
import { Recorder } from '../../../../packages/viz';
import { load } from '../../../../packages/viz/catalog';

const bundle = load(resolve(import.meta.dir, '../../../..'), resolve(import.meta.dir, '../scenario.json'));

test('the gallery executes each market and rolls back the failed child borrow', () => {
  const chain = new Chain();
  const recorder = new Recorder(chain, bundle);
  const { frames } = recorder.run();
  expect(frames.flatMap(({ tx }) => tx.ok ? [] : [tx.error])).toEqual([
    'Borrow exceeds maximum loan to value',
  ]);
  expect(frames[13].contracts).toEqual(frames[12].contracts);
  expect(frames[13].accounts).toEqual(frames[12].accounts);
  expect(frames[14].values['Debt in uusdc']).toBe('6132');
  expect(frames[14].values['Alice’s health factor']).toBe('0.913242009132420091');
  expect(frames[16].values).toEqual({
    'Alice’s health factor': '1.200312989045383411',
    'Debt in uusdc': '639',
    'Collateral in uosmo': '137',
    'Bob’s uusdc': '1507',
    'Bob’s uosmo': '862',
    'Protocol fee in uosmo': '1',
  });
  expect(chain.query('contract3', { positions: { account_id: '1' } }).data).toMatchObject({
    deposits: [],
    debts: [{ denom: 'uusdc', amount: '639' }],
    lends: [{ denom: 'uosmo', amount: '137' }],
  });
}, 30000);

test('a depositor with no debt can withdraw before the oracle publishes a price', () => {
  const chain = new Chain();
  const scenario = structuredClone(bundle.scenario);
  // Keep the actual market setup but omit price updates and the loan.
  scenario.steps = scenario.steps.filter(step =>
    'code' in step ? step.code <= 3 : step.address === 'contract0' || 'init_asset' in (step.msg ?? {})
  );
  delete scenario.focus;
  const { frames } = new Recorder(chain, { ...bundle, scenario }).run();
  expect(frames.every(frame => frame.tx.ok)).toBe(true);
  expect(chain.query('contract1', { price: { denom: 'uosmo' } }).ok).toBe(false);
  const funds = [{ denom: 'uosmo', amount: '1000' }];
  expect(chain.execute('alice', 'contract2', { deposit: {} }, funds).ok).toBe(true);
  expect(chain.execute('alice', 'contract2', { withdraw: { denom: 'uosmo' } }, []).ok).toBe(true);
  expect(chain.query('contract2', { user_collaterals: { user: 'alice' } }).data).toEqual([]);
}, 30000);

test('every price and payment respects share rounding and rejected liquidations', () => {
  const recorder = new Recorder(new Chain(), bundle);
  const controls = bundle.scenario.parameters!;
  const range = (name: string) => {
    const { min, max, step } = controls[name];
    return Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);
  };
  for (const price of range('price')) {
    for (const payment of range('payment')) {
      const { frames } = recorder.run({ price, payment });
      const [before, liquidation, withdrawal] = frames.slice(-3);
      expect(before.tx.ok).toBe(true);
      if (price * 800 >= 6132) {
        expect(liquidation.tx.error).toBe('Cannot liquidate healthy position');
        expect(withdrawal.tx.error).toBe('Invalid withdrawal');
        expect(withdrawal.values).toEqual(before.values);
        continue;
      }
      expect(liquidation.tx.ok).toBe(true);
      expect(withdrawal.tx.ok).toBe(true);
      const v = withdrawal.values;
      const spent = 7000 - Number(v['Bob’s uusdc']);
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThanOrEqual(payment);
      // The half-year index is exactly 327/320. Red Bank rounds debt shares
      // up, truncates their indexed product, then rounds the debt up again.
      const unpaid = BigInt(6132 - spent) * 1_000_000n;
      const shares = (unpaid * 320n + 326n) / 327n;
      const indexed = (shares * 327n) / 320n;
      expect(v['Debt in uusdc']).toBe(String((indexed + 999_999n) / 1_000_000n));
      expect(Number(v['Collateral in uosmo']) + Number(v['Bob’s uosmo']) + Number(v['Protocol fee in uosmo'])).toBe(1000);
    }
  }
}, 30000);
