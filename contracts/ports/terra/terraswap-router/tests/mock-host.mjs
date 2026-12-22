// This module replaces the default engine import only in this local CWFiddle bundle.
import { Chain as Engine } from '../../../../../packages/engine';
export { inspect } from '../../../../../packages/engine';

export let current;
export class Chain extends Engine {
  constructor() {
    super(
      { chainId: 'mock-terra' },
      {
        customMessage(sender, request) {
          return (
            sender === 'contract0' &&
            JSON.stringify(request) === '{"token":{"create_denom":{"subdenom":"ticket"}}}'
          );
        },
        customQuery(request) {
          const q = request.token?.full_denom;
          if (q?.creator_addr !== 'contract0' || q.subdenom !== 'ticket')
            throw Error('Unknown mock token factory request');
          return { denom: 'factory/contract0/ticket' };
        },
      },
    );
    current = this;
    // The mock pool pays out its own inventory, including on the second hop.
    this.account(
      'contract1',
      ['ubbb', 'uatom'].map((denom) => ({ denom, amount: '10000' })),
    );
  }
}
