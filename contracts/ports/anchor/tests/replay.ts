// Replay the gallery file itself. Write exact readings for the independent Rust run.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { load } from '../../../../packages/viz/catalog';
import { recorder, root } from '../../../../packages/viz/check';

const bundle = load(root, resolve(import.meta.dir, '../scenario.json'));
const { scenario } = bundle;
const sim = recorder(bundle);
const cases = [];
// Use the same instances to test alternative terms. The recorder restores
// the committed snapshot immediately preceding the first changed message.
const priceStep = scenario.steps[19].msg as { feed_price: { prices: string[][] } };
const fundingStep = scenario.steps[15].funds!;
assert.equal(priceStep.feed_price.prices[0][1], '8');
assert.equal(fundingStep[0].amount, '20000');
for (const [price, reserve] of [
  [8, 20000],
  [6, 1000],
  [10, 100000],
  [11, 20000],
  [12, 20000],
]) {
  priceStep.feed_price.prices[0][1] = String(price);
  fundingStep[0].amount = String(reserve);
  const controls = { price, reserve };
  const { frames } = sim.run();
  const errors = frames.flatMap(({ tx }, i) => (tx.ok ? [] : [[i + 1, tx.error]]));
  assert.deepEqual(errors, price >= 11 ? [[22, 'Cannot liquidate a safe loan']] : []);
  assert.equal(frames[16].values['Yield reserve (uusd)'], String(reserve));
  assert.equal(frames[17].values['Debt (uusd)'], '499999');
  assert.equal(frames[19].values['Limit (uusd)'], String(price * 50000));
  assert.equal(
    frames[20].values['Yield reserve (uusd)'],
    String(reserve - Math.min(6500, reserve / 5)),
  );
  assert.equal(frames[22].values['Alice’s aUST units'], '900000');
  if (price === 8 && reserve === 20000) {
    assert.equal(frames[20].values['uusd per aUST unit'], '1.00275');
    assert.equal(frames[21].values['Locked units'], '57910');
    assert.equal(frames[21].values['Yield reserve (uusd)'], '19198');
    assert.equal(frames[21].values['Debt (uusd)'], '185314');
    assert.equal(frames[22].values['Alice’s uusd'], '100307');
  }
  cases.push({
    controls,
    frames: frames.map(({ tx, values }) => ({ error: tx.error ?? null, values })),
  });
}
await Bun.write(resolve(import.meta.dir, '../build/replay.json'), JSON.stringify(cases));
console.log(`Verified ${cases.length} runs of ${scenario.steps.length} steps in the interpreter`);

const bids = recorder(load(root, resolve(import.meta.dir, '../bid.scenario.json')));
for (let price = 6; price <= 16; price++) {
  const { frames } = bids.run({ price });
  assert.ok(frames.slice(0, -1).every(({ tx }) => tx.ok));
  const { tx, values } = frames.at(-1)!;
  const cost = Math.floor((42090 * price * 95) / 100);
  const failed = cost > 600000;
  const paid = failed ? 0 : cost;
  const fee = Math.floor(paid / 100);
  assert.equal(tx.error, failed ? 'Insufficient bid balance' : undefined);
  assert.equal(values['Market payment (uusd)'], String(paid - fee));
  assert.equal(values['Fee (uusd)'], String(fee));
  assert.equal(values['Remaining bid (uusd)'], String(600000 - paid));
  assert.equal(values['Units in custody'], failed ? '42090' : '0');
  assert.equal(values['Bidder’s units'], failed ? '0' : '42090');
}
console.log('Verified all 11 bid prices and rollback at 16 uusd');
