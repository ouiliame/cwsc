// A passing round trip alone would also pass if the comparison were skipped.
import { strictEqual, throws } from 'node:assert/strict';
import { join } from 'node:path';
import { suite } from '../index';
import { Trial } from '../context';
import { Metrics } from '../metrics';
import { prepare } from '../runner';
import { buildRust, Mismatch, replay } from '../rust';
import { loadSource } from '../source';

const source = loadSource(
  join(import.meta.dir, 'native.ts'),
  suite('../../../contracts/examples/counter/src/Counter.cws', [])
);
const binary = buildRust([source]);
const { chain, id, metrics } = prepare(new Metrics(source, false));
const trial = new Trial(chain, id, metrics, false, true, () => {});
trial.instantiate();
trial.execute('alice', { increment: {} });
strictEqual(trial.query({ count: {} }), 1);
replay(binary, 0, trial);
const receipt = trial.calls[1];
for (const field of ['state', 'bank', 'result'] as const) {
  const saved = structuredClone(receipt);
  if (field === 'state') receipt.snapshot!.state.count = 9;
  if (field === 'bank')
    receipt.snapshot!.bank.alice = [{ amount: '1', denom: 'utest' }];
  if (field === 'result') receipt.result.events = [];
  throws(
    () => replay(binary, 0, trial),
    (e) => e instanceof Mismatch && e.position === 2 && e.field === field
  );
  Object.assign(receipt, saved);
}
console.log(
  'Rust replay detected changed storage, balances and events at the expected call.'
);
