import assert from 'node:assert/strict';
import { session } from '../../../osmosis/swaprouter/tests/runtime.mjs';
import { Chain } from '../../../../../packages/engine/index.ts';
import { source, config, note } from '../fiddle.mjs';

const { initial, run } = session(source, config);
assert.ok(initial.ok, initial.result);
const ask = id => run('query/balance', 'alice', { query_id: id }, []);
const balance = ask(1);
assert.ok(balance.ok, balance.result);
assert.deepEqual(JSON.parse(balance.result.slice('#balance'.length)), {
  balances: { coins: [{ denom: 'uosmo', amount: '8278104' }] }, last_submitted_local_height: 987,
});
assert.equal(ask(2).ok, false);
assert.equal(ask(1).result, balance.result);

// Sudo is a privileged host call. It is unavailable to the sender selector.
const chain = new Chain();
const mock = config.dependencies[0];
assert.ok(chain.instantiate('alice', chain.storeCode(mock.source), mock.init).ok);
const init = chain.instantiate('alice', chain.storeCode(source), {});
const tx = chain.execute('alice', init.address, { register_balances_query: config.args['exec/register_balances_query'] });
assert.ok(tx.ok, tx.error);
const callback = id => ({ kv_query_result: { query_id: id } });
assert.ok(chain.sudo(init.address, callback(1)).ok);
const state = chain.state(init.address);
assert.equal(state.submitted['1'], 987);
assert.equal(chain.sudo(init.address, callback(2)).ok, false);
assert.deepEqual(chain.state(init.address), state);
console.log(note, balance.result);
