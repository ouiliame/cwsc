import { Chain as Interpreter } from '../../../../packages/engine';
export { inspect } from '../../../../packages/engine';

const denom = 'factory/contract0/participation';
export class Chain extends Interpreter {
  constructor() {
    super(
      { height: 42 },
      {
        customQuery(input) {
          const { voting_power_at: vote, full_denom: token } = input as Record<
            string,
            Record<string, unknown>
          >;
          if (vote?.height === 40)
            return { power: vote.address === 'alice' ? '7' : '0' };
          if (
            token?.creator_addr === 'contract0' &&
            token.subdenom === 'participation'
          )
            return { denom };
          throw Error('The Juno mock has data for height 40 only');
        },
        customMessage(sender, input) {
          if (sender !== 'contract0') return false;
          const { create_denom: create, mint_tokens: mint } = input as Record<
            string,
            Record<string, unknown>
          >;
          return (
            create?.subdenom === 'participation' ||
            (mint?.denom === denom &&
              mint.amount === '1' &&
              mint.mint_to_address === 'alice')
          );
        },
      },
    );
  }
}
