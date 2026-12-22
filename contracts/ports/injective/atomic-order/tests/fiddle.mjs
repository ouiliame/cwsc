import { withBalances } from '../../../terra/terraswap-router/tests/balances.mjs';
import { session } from '../../../../../apps/web/src/components/fiddle/runtime.mjs';
import { account, current, marketId } from './mock-host.mjs';
import atomic from '../src/AtomicOrder.cws';
import rules from '../../market-rules/src/MarketRules.cws';
import bindings from '../bindings/src/lib.cws';

// The interpreter lacks address conversion, market ID normalization and reply data. Expose the
// substitutions in the editor and keep the release source unchanged.
const innerTrade =
  '0a13383030303030303030303030303030303030301216313030303030303030303030303030303030303030301a143336303030303030303030303030303030303030';
const source = atomic
  .replace(/^import .*$/m, bindings)
  .replace(
    /if market_id\.len\(\).*\n    let id = market_id\.to_lowercase\(\);/,
    '// The mock accepts only the exact market ID from the upstream test.\n    let id = market_id;',
  )
  .replace('Addr.canonicalize!($env.contract.address)', 'Hex.decode!("' + account + '")')
  .replace(
    /let nested = Proto\.read_text!\(2, \$data\);\s*let trade = Hex.decode!\(Hex.encode\(nested\)\);/,
    '// Mock fill from the upstream test, field 2 of the order response.\n    let trade = Hex.decode!("' +
      innerTrade +
      '");',
  );
export const cases = [
  {
    title: 'Atomic spot order',
    source,
    note: 'Mock exchange. The session supplies a fixed address and one fill for 8 INJ at 1,000 USDT each. Alice deposits 9,000 USDT. The contract starts with 8 INJ for her payout. The exchange does not debit the cost. Restart to repeat.',
    args: { 'exec/swap_spot': { quantity: '8', price: '1000' } },
    config: {
      args: { 'instantiate/instantiate': { market_id: marketId } },
      funds: { 'exec/swap_spot': [{ denom: 'USDT', amount: '9000' }] },
    },
  },
  {
    title: 'Minimum order value',
    source: rules.replace(/^import .*$/m, bindings),
    note: 'Mock exchange. The minimum order value is 1 USDT. Try a price of 0.49 with a quantity of 2.',
    args: { 'query/check_value': { market_id: marketId, price: '0.5', quantity: '2' } },
    config: { args: {}, funds: {} },
  },
];
export function start(example, source = example.source) {
  const live = session(source, { creator: 'alice', sender: 'alice', ...example.config });
  if (example !== cases[0]) return live;
  return withBalances(live, current, [
    ['alice', 'INJ'],
    ['alice', 'USDT'],
  ]);
}
