import { strictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/CW721Nft.cws', [
  test('a mint adds one token', (t) => {
    t.instantiate('alice', { name: 'Passes', symbol: 'PASS' });
    t.execute('alice', { mint: { token_id: '1', owner: 'bob', token_uri: 'pass/1' } });
    strictEqual(t.query({ num_tokens: {} }), 1);
  }),
]);
