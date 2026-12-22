import { strictEqual } from 'node:assert/strict';
import { suite, test } from '../../../packages/testing';

export default suite('./src/Inheritance.cws', [
  test('the inherited handler uses the child step', (t) => {
    t.instantiate();
    t.execute('alice', { advance: {} });
    strictEqual(t.query({ base_value: {} }), 12);
  }),
]);
