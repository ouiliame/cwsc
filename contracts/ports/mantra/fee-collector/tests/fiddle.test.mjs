import { strict as assert } from 'node:assert';
import { bundleFiddle } from '../../../terra/terraswap-router/tests/bundle.mjs';
const {
  cases: [fee, limit],
  start,
} = await bundleFiddle(import.meta.dir, 'MANTRA contracts');
const app = start(fee);
const id = 'exec/update_ownership';
const offer = fee.args[id];
const update = (sender, action, funds = []) => app.run(id, sender, action, funds);
assert.ok(app.initial.ok, app.initial.result);
assert.equal(update('bob', offer).ok, false);
assert.equal(update('alice', offer, [{ denom: 'uatom', amount: '1' }]).ok, false);
const tx = update('alice', offer);
assert.ok(tx.ok, tx.result);
assert.equal(update('alice', 'accept_ownership').ok, false);
assert.equal(update('bob', 'accept_ownership').ok, true);
assert.match(app.run('query/ownership', 'alice', {}, []).result, /"owner":"bob"/);
assert.equal(update('bob', 'renounce_ownership').ok, true);
const hooks = start(limit);
assert.ok(hooks.initial.ok, hooks.initial.result);
const block = 'mock/block_before_send',
  track = 'mock/track_before_send';
const invoke = (type, args) => hooks.run(type, 'alice', args, []);
const allowed = invoke(block, limit.args[block]);
assert.ok(allowed.ok, allowed.result);
assert.match(invoke(block, limit.args[track]).result, /exceeds limit/);
assert.equal(invoke(track, limit.args[track]).ok, true);
assert.match(invoke('query/last_tracked', {}).result, /"11"/);
console.log('MANTRA CWFiddle sessions passed');
