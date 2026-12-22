import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { session } from '../../../osmosis/swaprouter/tests/runtime.mjs';
import { Chain } from '../../../../../packages/engine/index.ts';
import { source, config, note } from '../fiddle.mjs';

const editor = session(source, config);
assert.ok(editor.initial.ok, editor.initial.result);
const tx = editor.run('exec/send_to_burn_account', 'bob', {}, []);
assert.ok(tx.ok, tx.result);
const received = editor.run('query/received', 'bob', {}, []);
assert.ok(received.ok, received.result);
assert.deepEqual(JSON.parse(received.result.slice('#received'.length)), [
  { denom: 'uaaa', amount: '80' }, { denom: 'ubbb', amount: '11' },
]);

// Execute the unmodified port against the native custom-query hook as well.
const contract = readFileSync(new URL('../src/ClassicSender.cws', import.meta.url), 'utf8');
const sink = 'terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu';
const funds = [{ denom: 'uluna', amount: '110' }, { denom: 'uusd', amount: '111' }];
const caps = { uluna: '30', uusd: '1000' };
const chain = new Chain({}, {
  customQuery({ route, query_data }) {
    assert.equal(route, 'treasury');
    return query_data.tax_rate ? { rate: '0.1' } : { cap: caps[query_data.tax_cap.denom] };
  },
});
chain.account('alice', funds);
const init = chain.instantiate('alice', chain.storeCode(contract), {}, { funds });
const sent = chain.execute('bob', init.address, { send_to_burn_account: {} });
assert.ok(sent.ok, sent.error);
assert.equal(String(chain.balance(sink, 'uluna')), '80');
assert.equal(String(chain.balance(sink, 'uusd')), '11');
assert.equal(String(chain.balance(init.address, 'uluna')), '30');
assert.equal(String(chain.balance(init.address, 'uusd')), '100');
console.log(note);
