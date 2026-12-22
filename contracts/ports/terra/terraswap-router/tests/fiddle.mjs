import { current } from './mock-host.mjs';
import { withBalances } from './balances.mjs';
import { session } from '../../../../../apps/web/src/components/fiddle/runtime.mjs';
import router from '../src/TerraswapRouter.cws';
import ticket from '../../ticket-denom/src/TicketDenom.cws';
import bindings from '../../ticket-denom/bindings/src/lib.cws';

const types = `
enum AssetInfo { #NativeToken(denom: String), #Token(contract_addr: String) }
struct Asset(info: AssetInfo, amount: U128)
`;
const factory =
  types +
  `
contract MockFactory {
  struct Pair(asset_infos: [AssetInfo; 2], contract_addr: String, liquidity_token: String, asset_decimals: [U8; 2])
  #instantiate() {}
  query #pair(asset_infos: [AssetInfo; 2]) -> Pair {
    return Pair(asset_infos, "contract1", "mocktoken", [6,6]);
  }
}`;
const pool =
  types +
  `
contract MockPool {
  struct Quote(return_amount: U128, spread_amount: U128, commission_amount: U128)
  struct Reverse(offer_amount: U128, spread_amount: U128, commission_amount: U128)
  #instantiate() {}
  query #simulation(offer_asset: Asset) -> Quote {
    return Quote(offer_asset.amount.checked_sub!(U128(1)), U128(0), U128(1));
  }
  query #reverse_simulation(ask_asset: Asset) -> Reverse {
    return Reverse(ask_asset.amount.checked_add!(U128(1)), U128(0), U128(1));
  }
  exec #swap(offer_asset: Asset, belief_price?: Dec, max_spread?: Dec, to?: String, deadline?: U64) {
    let denom = offer_asset.info.denom;
    let amount = must_pay!($info, denom);
    if offer_asset.amount != amount { fail! "Wrong payment"; }
    let output = "ubbb";
    if denom == "ubbb" { output = "uatom"; }
    let recipient = Addr.validate!(to ?? String($info.sender));
    exec! Bank.#send(recipient, [Coin(amount.checked_sub!(U128(1)), output)]);
  }
}`;
const native = (denom) => ({ native_token: { denom } });
const hop = (from, to) => ({
  terra_swap: { offer_asset_info: native(from), ask_asset_info: native(to) },
});
const operations = [hop('uaaa', 'ubbb'), hop('ubbb', 'uatom')];
const swap = 'exec/execute_swap_operations';
export const cases = [
  {
    title: 'TerraSwap router',
    source: router,
    note: 'Mock factory and pool. The pool takes one unit per swap. Send 12 uaaa to receive 10 uatom, then raise minimum_receive to 11 to see the rollback.',
    args: {
      'query/simulate_swap_operations': { offer_amount: '12', operations },
      [swap]: { operations, minimum_receive: '10', to: 'bob' },
      'query/reverse_simulate_swap_operations': { ask_amount: '10', operations },
      'query/config': {},
    },
    config: {
      dependencies: [
        { source: factory, init: {} },
        { source: pool, init: {} },
      ],
      args: { 'instantiate/instantiate': { terraswap_factory: 'contract0' } },
      funds: { [swap]: [{ denom: 'uaaa', amount: '12' }] },
    },
  },
  {
    title: 'Ticket denomination',
    source: ticket.replace(/^import .*$/m, bindings),
    note: 'Mock Terra token factory. Alice can register once. The mock checks the request and derives the name. It charges no fee and creates no tokens.',
    args: { 'query/denomination': {}, 'exec/register': {} },
    config: { args: {}, funds: {} },
  },
];
export function start(example, source = example.source) {
  const live = session(source, { creator: 'alice', sender: 'alice', ...example.config });
  if (example !== cases[0]) return live;
  return withBalances(live, current, [
    ['alice', 'uaaa'],
    ['bob', 'uatom'],
  ]);
}
