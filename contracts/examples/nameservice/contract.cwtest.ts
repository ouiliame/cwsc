import { deepStrictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/Nameservice.cws', [
  test('registration saves the sender', (t) => {
    const price = { denom: 'utest', amount: '3' };
    t.account('alice', [price]);
    t.instantiate('alice', { purchase_price: price, transfer_price: price });
    t.execute('alice', { register: { name: 'sample' } }, [price]);
    deepStrictEqual(t.query({ resolve: { name: 'sample' } }), { owner: 'alice' });
  }),
]);
