import { suite, test } from '../../../packages/testing';

// This historical fixture has partial Rust output. Exercise only its message decoder.
export default suite('./src/TerraswapToken.cws', [
  test('token initialization requires a name', (t) => {
    t.rejectInit('alice', {}, 'Missing field name');
  }),
]);
