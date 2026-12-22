import assert from 'node:assert/strict';
import { session } from '../../../osmosis/swaprouter/tests/runtime.mjs';
import { source, config, note } from '../fiddle.mjs';

const editor = session(source, config);
assert.ok(editor.initial.ok, editor.initial.result);
const query = name => {
  const result = editor.run('query/' + name, 'alice', config.args['query/' + name] ?? {}, []);
  assert.ok(result.ok, result.result);
  return JSON.parse(result.result.slice(name.length + 1));
};
assert.equal(query('mock_supply'), '1000000');
assert.equal(query('payment_balance'), '999980');
assert.equal(query('get_user_number_of_tickets').tickets, '1');
const burn = 'exec/burn_tickets';
assert.equal(editor.run(burn, 'bob', config.args[burn], []).ok, false);
assert.equal(query('mock_supply'), '1000000');
const result = editor.run(burn, 'alice', config.args[burn], config.funds[burn]);
assert.ok(result.ok, result.result);
assert.equal(query('mock_supply'), '0');
assert.equal(query('payment_balance'), '1000000');
assert.equal(query('get_user_number_of_tickets').tickets, '0');
assert.equal(query('get_current_state').state, 'DrawFinished');
assert.equal(query('get_total_tickets_burned').total_burned, '1');
console.log(note);
