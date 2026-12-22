import { strict as assert } from 'node:assert';
import { scenario, variant } from '../../components/fiddle/scenarios.mjs';
import { session } from '../../components/fiddle/runtime.mjs';

// The build runs the source with the same inputs as the embedded editor.
// Follow-up calls exercise the additional inputs described in the text.
export function verify(sample, code, test) {
  const config = scenario(sample, test);
  const { source } = variant(sample, code.trim());
  assert.equal(source, code.trim(), sample + ' must run its original listing');
  const { initial, run } = session(source, config);
  assert.ok(initial.ok, sample + ' ' + initial.result);
  const query = 'query/' + Object.keys(test.query)[0];
  let state = initial.state;
  const step = ({ call = query, sender = 'alice', args, funds = [], error, expected }) => {
    const tx = run(call, sender, args ?? config.args[call] ?? {}, funds);
    const context = sample + ' ' + tx.result;
    assert.equal(tx.ok, !error, context);
    if (error) assert.ok(tx.result.endsWith('  ' + error), context);
    if (error || call.startsWith('query/')) assert.equal(tx.state, state, context);
    if (expected !== undefined) {
      const value = tx.result.slice(tx.result.indexOf('  ') + 2);
      assert.deepEqual(JSON.parse(value), expected, context);
    }
    state = tx.state;
    return tx;
  };
  // Each repaired example starts with a successful query when its preset
  // execute message should be rejected. The rejected call is tested below.
  if (test.execute.length && !test.suggest) {
    const call = 'exec/' + config.suggest;
    const tx = step({ call, sender: config.sender, funds: config.funds[call] });
    if (test.trace) assert.ok(tx.trace.includes(test.trace), tx.trace);
  }
  step({ expected: test.expected });
  for (const check of test.then ?? []) step(check);
}
