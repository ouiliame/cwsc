import { strictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/AtomicSwap.cws', [
  test('only the configured denomination is accepted', (t) => {
    t.account('alice', [{ denom: 'ubbb', amount: '10' }]);
    t.instantiate('alice', { allowed_denom: 'uaaa' });
    t.reject('alice', { deposit: {} }, 'InvalidDenom', [{ denom: 'ubbb', amount: '3' }]);
    strictEqual(t.balance('alice', 'ubbb'), '10');
  }),
]);
