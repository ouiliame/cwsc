import { current } from './mock-host.mjs';
import { session } from '../../../../../apps/web/src/components/fiddle/runtime.mjs';
import storage from '../src/TimestampStorage.cws';
import checkpoint from '../../checkpoint/src/Checkpoint.cws';
import bindings from '../bindings/src/lib.cws';

const config = { creator: 'alice', sender: 'alice', args: {}, funds: {} };
export const cases = [
  {
    title: 'Timestamped storage',
    source: storage.replace(/^import .*$/m, bindings),
    config,
    note: 'Mock Bitcoin tip and Babylon epochs. Save the five bytes once and look up their digest. The record belongs to epoch 4. Select mock/finalize_epoch_4 and then repeat the query.',
    args: {
      'exec/save_data': { data: '0102030405' },
      'query/query_data': {
        data_hash: '74f81fe167d99b4cb41d6d0ccda82278caee9f3e2f25d5e5a3936ff3dcec60d0',
      },
      'mock/finalize_epoch_4': {},
    },
  },
  {
    title: 'Block finality',
    source: checkpoint.replace(/^import .*$/m, bindings),
    config,
    note: 'Mock Babylon checkpoint. The last finalized epoch ends at Babylon block 30. Compare heights 30 and 31.',
    args: { 'query/status': { height: 30 } },
  },
];
export function start(example, source = example.source) {
  const live = session(source, config);
  const host = current;
  return {
    initial: live.initial,
    run(id, sender, args, funds) {
      if (id !== 'mock/finalize_epoch_4') return live.run(id, sender, args, funds);
      host.finalize();
      const address = host.contracts[0]?.address;
      return {
        ok: true,
        result: 'Mock Babylon host · Epoch 4 finalized',
        state: JSON.stringify(host.state(address), null, 2),
        trace: 'The mock host now reports epoch 5 and a finalized checkpoint at block 40.',
      };
    },
  };
}
