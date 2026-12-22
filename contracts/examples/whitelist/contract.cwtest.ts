import { strictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/CW1Whitelist.cws', [
  test('the owner can add an admin', (t) => {
    t.instantiate('alice');
    t.execute('alice', { add_admin: { admin: 'bob' } });
    strictEqual(t.query({ is_admin: { address: 'bob' } }), true);
  }),
]);
