import { Chain as Engine } from '../../../../../packages/engine';
export { inspect } from '../../../../../packages/engine';

// No Bitcoin node or Babylon validator participates. This tip is synthetic.
export let current;
export class Chain extends Engine {
  constructor() {
    const checkpoint = { epoch_number: 3, last_block_height: 30 };
    super(
      { chainId: 'mock-babylon' },
      {
        customQuery(q) {
          if (q.btc_tip)
            return {
              header_info: {
                height: 840000,
                header: {
                  version: 1,
                  prev_blockhash: 'a'.repeat(64),
                  merkle_root: 'b'.repeat(64),
                  time: 1713571767,
                  bits: 1,
                  nonce: 2,
                },
              },
            };
          if (q.epoch) return { epoch: Math.max(4, checkpoint.epoch_number + 1) };
          if (q.latest_finalized_epoch_info) return { epoch_info: { ...checkpoint } };
          throw Error('Unknown mock Babylon query');
        },
      },
    );
    current = this;
    this.finalize = () => {
      checkpoint.epoch_number = 4;
      checkpoint.last_block_height = 40;
    };
  }
}
