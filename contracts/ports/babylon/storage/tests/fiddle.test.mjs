import { strict as assert } from 'node:assert';
import { bundleFiddle } from '../../../terra/terraswap-router/tests/bundle.mjs';

const {
  cases: [storage, checkpoint],
  start,
} = await bundleFiddle(import.meta.dir, 'Babylon contracts');
const app = start(storage);
assert.ok(app.initial.ok, app.initial.result);
const run = (id) => app.run(id, 'alice', storage.args[id], []);
assert.equal(run('query/query_data').ok, false);
const tx = run('exec/save_data');
assert.ok(tx.ok, tx.result);
assert.match(tx.trace, /hash_string=74f81fe1/);
assert.equal(run('exec/save_data').ok, false);
assert.match(run('query/query_data').result, /"finalized":false/);
assert.ok(run('mock/finalize_epoch_4').ok);
assert.match(run('query/query_data').result, /"finalized":true/);
const blocks = start(checkpoint);
for (const height of [30, 31]) {
  const tx = blocks.run('query/status', 'alice', { height }, []);
  assert.ok(tx.ok, tx.result);
  assert.ok(tx.result.includes('"finalized":' + (height === 30)));
}
console.log('Babylon CWFiddle sessions passed');
