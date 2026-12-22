import type { Controls } from '../../../../../packages/viz';

export type Trial = {
  label: string;
  step: number;
  controls?: Controls;
};

type Study = {
  file: string;
  from: string;
  through: string;
  trials: Trial[];
  metrics?: string[];
};

export const studies: Record<string, Study> = {
  anchor: {
    file: 'anchor/src/AnchorOverseer',
    from: 'let missing = $state.rates.threshold_deposit_rate',
    through: 'subsidy = shortfall.min(',
    trials: [
      { label: 'Settle interest', step: 21 },
      { label: 'Liquidate loan', step: 22 },
      { label: 'Redeem aUST', step: 23 },
    ],
    metrics: [
      'Yield reserve (uusd)',
      'uusd per aUST unit',
      'Alice’s aUST units',
      'Alice’s uusd',
      'Debt (uusd)',
    ],
  },
  'terraswap-route': {
    file: 'terra/terraswap-router/src/TerraswapRouter',
    from: 'let current = $.balance!(asset_info, account)',
    through: 'fail! "assertion failed',
    trials: [
      { label: 'Minimum 992', step: 8, controls: { minimum: 992 } },
      { label: 'Minimum 993', step: 8, controls: { minimum: 993 } },
    ],
  },
  'astroport-route': {
    file: 'amm/astroport/src/AstroRouter',
    from: 'reply.success settle()',
    through: '$res.data = Some(serialize!(Receipt(amount)))',
    trials: [
      { label: 'Offer 10,000', step: 7, controls: { offer: 10000 } },
      { label: 'Offer 100,000', step: 7, controls: { offer: 100000 } },
    ],
  },
  'mars-credit': {
    file: 'credit/src/RedBank',
    from: 'let pay: U128 = debt.min(sent)',
    through: 'pay = pay.min(maximum)',
    trials: [
      { label: 'Price 7', step: 16, controls: { price: 7 } },
      { label: 'Price 8', step: 16, controls: { price: 8 } },
      { label: 'Withdraw at 7', step: 17, controls: { price: 7 } },
    ],
  },
  'mirror-mint': {
    file: 'classics/mirror/src/SyntheticMint',
    from: 'if $info.sender != $state.token',
    through: 'exec! Wasm.#execute($state.token, serialize!(Token.#Burn',
    trials: [
      { label: 'Mint', step: 4 },
      { label: 'Withdraw early', step: 5 },
      { label: 'Burn', step: 6 },
      { label: 'Withdraw', step: 7 },
    ],
  },
  'dao-dao': {
    file: 'dao-dao/src/SingleChoice',
    from: 'let request = Core.#VotingPowerAtHeight(String(voter)',
    through: 'if power == 0 { fail! "No voting power"',
    trials: [
      { label: 'Carol votes', step: 10 },
      { label: 'Alice votes', step: 11 },
      { label: 'Execute', step: 12 },
      { label: 'Failed batch', step: 17 },
    ],
  },
};
