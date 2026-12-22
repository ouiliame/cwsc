import { deepStrictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/TerraswapFactory.cws', [
  test('only the owner can change the token code', (t) => {
    t.instantiate('alice', { pair_code_id: 1, token_code_id: 2 });
    t.reject('bob', { update_config: { token_code_id: 3 } }, 'Unauthorized');
    deepStrictEqual(t.query({ config: {} }), { owner: 'alice', pair_code_id: 1, token_code_id: 2 });
  }),
]);
