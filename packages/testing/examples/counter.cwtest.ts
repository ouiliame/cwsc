import { strictEqual } from 'node:assert/strict';
import { gen, invariant, suite, test } from '../index';

export default suite('../../../contracts/examples/counter/src/Counter.cws', [
  test('only the owner can reset the counter', (t) => {
    t.instantiate('alice', { count: 7 });
    t.reject('bob', { reset: {} }, 'Unauthorized');
    strictEqual(t.query({ count: {} }), 7);
    t.execute('alice', { reset: {} });
    strictEqual(t.query({ count: {} }), 0);
    t.matchSnapshot('after reset');
  }),

  invariant(
    'the count follows every accepted message',
    gen.pick(['increment', 'decrement', 'reset']),
    {
      setup(t) {
        t.instantiate();
        return { count: 0 };
      },
      step(t, model, action) {
        const msg = { [action]: {} };
        if (action === 'decrement' && model.count === 0) {
          t.reject('alice', msg, 'CountIsZeroError');
          return;
        }
        t.execute('alice', msg);
        model.count =
          action === 'reset'
            ? 0
            : model.count + (action === 'increment' ? 1 : -1);
      },
      check(t, model) {
        strictEqual(t.query({ owner: {} }), 'alice');
        strictEqual(t.query({ count: {} }), model.count);
      },
    }
  ),
]);
