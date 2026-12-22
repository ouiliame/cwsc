import { strict as assert } from 'node:assert';
import { bundleFiddle } from '../../../terra/terraswap-router/tests/bundle.mjs';

const bundle = await bundleFiddle(import.meta.dir, 'Injective contracts');
const {
  cases: [order, market],
  start,
} = bundle;
// Keep the browser fixture byte-for-byte aligned with the Rust reply.
const fixture = await Bun.file(
  import.meta.dir + '/../build/upstream/contracts/atomic-order-example/src/tests.rs',
).text();
const raw = Buffer.from(fixture.match(/Binary::from_base64\("([^"]+)"\)/)[1], 'base64');
assert.equal(raw[0], 0x0a);
const second = 2 + raw[1];
assert.equal(raw[second], 0x12);
const fill = raw.subarray(second + 2);
assert.equal(fill.length, raw[second + 1]);
assert.ok(order.source.includes(fill.toString('hex')));
const app = start(order);
assert.ok(app.initial.ok, app.initial.result);
const swap = 'exec/swap_spot';
const send = (args, amount) => app.run(swap, 'alice', args, [{ denom: 'USDT', amount }]);
assert.equal(send(order.args[swap], '7999').ok, false);
assert.equal(send({ quantity: '7', price: '1000' }, '9000').ok, false);
const tx = send(order.args[swap], '9000');
assert.ok(tx.ok, tx.result);
assert.match(tx.result, /alice · INJ  0 → 8/);
assert.match(tx.result, /alice · USDT  9000 → 964/);
assert.match(send(order.args[swap], '9000').result, /alice · USDT  964 → 964/);
const query = start(market);
const id = 'query/check_value';
for (const price of ['0.49', '0.5']) {
  const value = query.run(id, 'alice', { ...market.args[id], price }, []);
  assert.ok(value.ok, value.result);
  assert.ok(value.result.includes('"meets_minimum":' + (price === '0.5')), value.result);
}
console.log('Injective CWFiddle sessions passed');
