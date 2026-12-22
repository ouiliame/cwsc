import { strictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/CW20Token.cws', [
  test('a transfer credits the recipient', (t) => {
    t.instantiate('alice', { name: 'Tickets', symbol: 'TIX', decimals: 0, initial_amount: 10 });
    t.execute('alice', { transfer: { recipient: 'bob', amount: 4 } });
    strictEqual(t.query({ balance: { address: 'bob' } }), 4);
  }),
]);
