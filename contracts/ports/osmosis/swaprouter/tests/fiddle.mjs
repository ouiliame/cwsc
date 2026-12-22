import assert from 'node:assert/strict';
import { session } from './runtime.mjs';
import { source, config, note } from '../fiddle.mjs';

const { initial, run } = session(source, config);
assert.ok(initial.ok, initial.result);
const pair = config.args['query/get_route'];
const get = () => run('query/get_route', 'bob', pair, []);
assert.match(get().result, /"pool_id":"2"/);
const swap = config.args['exec/swap'];
const send = slippage => session(source, config).run('exec/swap', 'bob', { ...swap, slippage }, config.funds['exec/swap']);
const fail = send({ min_output_amount: '21' });
assert.equal(fail.ok, false, fail.result);
assert.match(fail.result, /below minimum/);
assert.equal(fail.state, initial.state);
for (const slippage of [swap.slippage, { twap: { window_seconds: 1, slippage_percentage: '5' } }]) {
  const tx = send(slippage);
  assert.ok(tx.ok, tx.result);
  assert.equal(tx.state, initial.state);
  assert.match(tx.trace, /token_out_amount=20/);
  const data = JSON.parse(atob(JSON.parse(tx.result.slice("#swap".length))));
  assert.deepEqual(data, { original_sender: "bob", token_out_denom: "uatom", amount: "20" });
  console.log(note, data);
}
