// Run the public examples with the same loader and replay logic as the gallery.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { load } from '../../../packages/viz/catalog';
import { recorder, root } from '../../../packages/viz/check';

function replay(file: string) {
  const chain = recorder(load(root, resolve(import.meta.dir, file)));
  const initial = chain.run();
  for (const { tx } of initial.frames) assert.ok(!tx.error, tx.error);
  return { chain, initial };
}

for (const [pool, output, intermediate] of [
  ['astroport', 9867, 9871],
  ['terraswap', 992, 996],
] as const) {
  const { chain, initial } = replay(pool + '/scenario.json');
  const final = initial.frames.at(-1)!.values;
  assert.equal(final['Bob (uccc)'], String(10000 + output));
  assert.equal(final['First pool (ubbb)'], String(1000000 - intermediate));
  assert.equal(final['Second pool (ubbb)'], String(1000000 + intermediate));
  assert.equal(final['Second pool (uccc)'], String(1000000 - output));
  if (pool === 'astroport') assert.equal(final['Stable invariant D'], '2000003');

  // Bob has 10,000 coins already. No part of that balance can satisfy the minimum.
  const trade = (minimum: number) => chain.run({ ...initial.controls, minimum }).frames.at(-1)!;
  const failed = trade(output + 1);
  assert.match(failed.tx.error ?? '', /minimum receive/i);
  assert.deepEqual(failed.values, initial.frames.at(-2)!.values);
  assert.deepEqual(trade(output).values, final);
  for (const offer of [1000, 100000]) {
    const last = chain.run({ offer, minimum: 0 }).frames.at(-1)!;
    assert.ok(!last.tx.error, last.tx.error);
    assert.equal(last.values['First pool (uaaa)'], String(1000000 + offer));
  }
  console.log(pool, 'paid', output, 'and reversed both pools at', output + 1);
}

const { chain, initial } = replay('astroport/rewards.scenario.json');
for (const rate of [initial.controls.rate, 2, 100]) {
  const { frames } = chain.run({ rate });
  for (const { tx } of frames) assert.ok(!tx.error, tx.error);
  assert.equal(frames.at(-3)!.values['Alice pending'], String(10 * rate));
  const last = frames.at(-1)!.values;
  assert.equal(last['Alice paid'], String(20 * rate));
  assert.equal(last['Alice pending'], String(5 * rate));
  assert.equal(last['Bob paid'], String(15 * rate));
  assert.equal(last['Bob pending'], null);
  console.log('astroport-rewards', rate, 'per second', last);
}
