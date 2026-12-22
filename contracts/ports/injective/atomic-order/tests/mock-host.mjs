import { Chain as Engine } from '../../../../../packages/engine';
export { inspect } from '../../../../../packages/engine';

export const marketId = '0x78c2d3af98c517b164070a739681d4bd4d293101e7ffc3a30968945329b47ec6';
export const account = 'ade4a5f5803a439835c636395a8d648dee57b2fc';
export let current;
export class Chain extends Engine {
  constructor() {
    super(
      { chainId: 'mock-injective' },
      {
        customQuery(req) {
          if (req.route !== 'exchange' || req.query_data?.spot_market?.market_id !== marketId)
            return { market: null };
          return {
            market: {
              market_id: marketId,
              ticker: 'INJ/USDT',
              base_denom: 'INJ',
              quote_denom: 'USDT',
              maker_fee_rate: '0.01',
              taker_fee_rate: '0.1',
              relayer_fee_share_rate: '0.4',
              status: 1,
              min_price_tick_size: '0.000000000000001',
              min_quantity_tick_size: '1000000000000000',
              min_notional: '1',
            },
          };
        },
        customMessage(sender, msg) {
          const buy = msg.msg_data?.create_spot_market_order;
          const order = buy?.order;
          const info = order?.order_info;
          return (
            msg.route === 'exchange' &&
            buy?.sender === sender &&
            order?.market_id === marketId &&
            order.order_type === 9 &&
            info?.subaccount_id === '0x' + account + '0'.repeat(24) &&
            info.fee_recipient === sender &&
            info.quantity === '8' &&
            info.price === '1000'
          );
        },
      },
    );
    current = this;
    // The interpreter does not clear an exchange order. Prefund the test payout.
    this.account('contract0', [{ denom: 'INJ', amount: '8' }]);
  }
  account(address, coins = []) {
    return super.account(
      address,
      address === 'alice' ? [...coins, { denom: 'USDT', amount: '9000' }] : coins,
    );
  }
}
