import { strict as assert } from 'node:assert';
import { bundleFiddle } from './bundle.mjs';

const {
  cases: [router, ticket],
  start,
} = await bundleFiddle(import.meta.dir, 'Terra contracts');
const routerSession = start(router);
assert.ok(routerSession.initial.ok, routerSession.initial.result);
const run = (id, args = router.args[id]) =>
  routerSession.run(id, 'alice', args, router.config.funds[id] ?? []);
assert.match(run('query/simulate_swap_operations').result, /"amount":"10"/);
assert.match(run('query/reverse_simulate_swap_operations').result, /"amount":"12"/);
const swap = 'exec/execute_swap_operations';
const failure = run(swap, { ...router.args[swap], minimum_receive: '11' });
assert.equal(failure.ok, false);
assert.match(failure.result, /minimum receive amount/);
const success = run(swap);
assert.ok(success.ok, success.result);
assert.match(failure.result, /bob · uatom  100 → 100/);
assert.match(success.result, /bob · uatom  100 → 110/);
const tickets = start(ticket);
const register = (sender) => tickets.run('exec/register', sender, {}, []);
assert.equal(register('bob').ok, false);
assert.match(
  tickets.run('query/denomination', 'alice', {}, []).result,
  /factory\/contract0\/ticket/,
);
const issued = register('alice');
assert.ok(issued.ok, issued.result);
assert.equal(register('alice').ok, false);
console.log('Terra CWFiddle sessions passed');
