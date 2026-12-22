import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const pair = { input_denom: 'uosmo', output_denom: 'uatom' };
const route = { ...pair, pool_route: [
  { pool_id: '2', token_out_denom: 'uion' },
  { pool_id: '3', token_out_denom: 'uatom' },
] };
const input_coin = { denom: pair.input_denom, amount: '40' };
const swap = { input_coin, output_denom: pair.output_denom, slippage: { min_output_amount: '20' }, route: null };

export const note = 'Local mock pools exchange 40 uosmo for 20 uatom. The router starts with 80 uatom for payouts. Raise the minimum to 21 to reject the trade.';
export const config = {
  creator: 'alice', sender: 'bob', suggest: 'swap',
  args: {
    'instantiate/instantiate': { owner: 'alice' },
    'exec/set_route': route, 'exec/swap': swap, 'exec/transfer_ownership': { new_owner: 'bob' },
    'query/get_route': pair, 'query/get_owner': {},
  },
  funds: { 'instantiate/instantiate': [{ denom: 'uatom', amount: '80' }], 'exec/swap': [input_coin] },
  dependencies: [{ source: read('example/MockPools.cws'), init: {} }],
  setup: [{ name: 'set_route', sender: 'alice', args: route }],
};

// The stock CWFiddle session accepts Wasm dependencies. Preserve the swap
// protobuf and its reply handler while routing host calls to the fixture.
export const source = '// CWFiddle only. ' + note + '\n' + read('src/SwapRouter.cws')
  .replace('contract SwapRouter {', `contract SwapRouter {
  enum Mock { #Pool(data: Binary), #Quote(data: Binary), #Swap(data: Binary) }`)
  .replaceAll('hop.pool_id.u64()', 'U64(hop.pool_id)')
  .replace('Chain.#query[PoolQuery, Pool](request)', 'Wasm.#smart[Pool]("contract0", Mock.#Pool(request.data))')
  .replace('Chain.#query[PoolQuery, Price](request)', 'Wasm.#smart[Price]("contract0", Mock.#Quote(request.data))')
  .replace('Stargate.#send("/osmosis.poolmanager.v1beta1.MsgSwapExactAmountIn", Proto.join(fields))',
    'Wasm.#execute("contract0", serialize!(Mock.#Swap(Proto.join(fields))), [input_coin])');
