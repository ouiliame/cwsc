import { Chain as Interpreter } from '../../../../packages/engine';
export { inspect } from '../../../../packages/engine';

let latest: Chain;
export function advance(seconds: number) {
  latest.advanceBlock(seconds);
}

// This mock recognizes one test distribution. No tokens are issued.
export class Chain extends Interpreter {
  constructor() {
    super(
      {},
      {
        customMessage(sender, message) {
          const input = message as {
            create_stakedrop?: Record<string, unknown>;
          };
          const drop = input.create_stakedrop;
          return (
            sender === 'contract0' &&
            drop?.denom === 'factory/contract0/ink' &&
            drop.amount === '800' &&
            drop.start_block === 13000 &&
            drop.end_block === 13080
          );
        },
      },
    );
    latest = this;
  }
}
