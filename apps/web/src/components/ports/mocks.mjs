import { session } from '../fiddle/runtime.mjs';
import { select } from './host.mjs';
import { Chain as Hub } from '../../../../../contracts/ports/cosmoshub/stake-lock/host';
import { Chain as Chihuahua, advance } from '../../../../../contracts/ports/chihuahua/stakedrop/host';
import { Chain as Xion } from '../../../../../contracts/ports/xion/platform-send/host';
import { Chain as Juno } from '../../../../../contracts/ports/juno/participation/host';
import collection from '../../../../../contracts/ports/cosmoshub/sg721-base/src/Collection.cws';
import nft from '../../../../../contracts/ports/cosmoshub/sg721-base/fiddle.json';
import prediction from '../../../../../contracts/ports/chihuahua/prediction/src/Prediction.cws';
import round from '../../../../../contracts/ports/chihuahua/prediction/fiddle.json';
import treasury from '../../../../../contracts/ports/xion/treasury/src/Treasury.cws';
import grants from '../../../../../contracts/ports/xion/treasury/fiddle.json';
import participation from '../../../../../contracts/ports/juno/participation/src/Participation.cws';
import juno from '../../../../../contracts/ports/juno/participation/bindings/src/lib.cws';
import power from '../../../../../contracts/ports/juno/participation/fiddle.json';
import lock from '../../../../../contracts/ports/cosmoshub/stake-lock/src/StakeLock.cws';
import gaia from '../../../../../contracts/ports/cosmoshub/stake-lock/bindings/src/lib.cws';
import tokenize from '../../../../../contracts/ports/cosmoshub/stake-lock/fiddle.json';
import stakedrop from '../../../../../contracts/ports/chihuahua/stakedrop/src/Stakedrop.cws';
import factory from '../../../../../contracts/ports/chihuahua/stakedrop/bindings/src/lib.cws';
import staking from '../../../../../contracts/ports/chihuahua/stakedrop/fiddle.json';
import transfer from '../../../../../contracts/ports/xion/platform-send/src/PlatformSend.cws';
import platform from '../../../../../contracts/ports/xion/platform-send/bindings/src/lib.cws';
import forward from '../../../../../contracts/ports/xion/platform-send/fiddle.json';

import swaprouter from '../../../../../contracts/ports/osmosis/swaprouter/fiddle.mjs';
import neutron from '../../../../../contracts/ports/neutron/interchain-balance/fiddle.mjs';
import tickets from '../../../../../contracts/ports/coreum/tickets/fiddle.mjs';
import classic from '../../../../../contracts/ports/terra-classic/send-to-burn-address/fiddle.mjs';

import * as terra from '../../../../../contracts/ports/terra/terraswap-router/tests/fiddle.mjs';
import * as injective from '../../../../../contracts/ports/injective/atomic-order/tests/fiddle.mjs';
import * as mantra from '../../../../../contracts/ports/mantra/fee-collector/tests/fiddle.mjs';
import * as babylon from '../../../../../contracts/ports/babylon/storage/tests/fiddle.mjs';
import { Chain as Terra } from '../../../../../contracts/ports/terra/terraswap-router/tests/mock-host.mjs';
import { Chain as Injective } from '../../../../../contracts/ports/injective/atomic-order/tests/mock-host.mjs';
import { Chain as Mantra } from '../../../../../contracts/ports/mantra/fee-collector/tests/mock-host.mjs';
import { Chain as Babylon } from '../../../../../contracts/ports/babylon/storage/tests/mock-host.mjs';

const link = (code, bindings) => code.replace(/^import .*$/m, () => bindings);
const examples = {
  'sg721-base': { source: collection, config: nft, host: Hub },
  'stake-lock': { source: link(lock, gaia), config: tokenize, host: Hub },
  prediction: { source: prediction, config: round, host: Chihuahua },
  stakedrop: { source: link(stakedrop, factory), config: staking, host: Chihuahua },
  participation: { source: link(participation, juno), config: power, host: Juno },
  treasury: { source: treasury, config: grants, host: Xion },
  'platform-send': { source: link(transfer, platform), config: forward, host: Xion },
  swaprouter, tickets, 'interchain-balance': neutron, 'send-to-burn-address': classic,
};
for (const [host, fixture, ids] of [
  [Terra, terra, ['terraswap-router','ticket-denom']],
  [Injective, injective, ['atomic-order','market-rules']],
  [Mantra, mantra, ['fee-collector','transfer-limit']],
  [Babylon, babylon, ['storage','checkpoint']],
]) ids.forEach((id, index) => {
  examples[id] = { ...fixture.cases[index], host, create: source => fixture.start(fixture.cases[index], source) };
});

export function start(id, edited) {
  const example = examples[id];
  const { config, host, args = {} } = example;
  const source = edited ?? example.source;
  select(host);
  const live = example.create ? example.create(source) : session(source, config);
  if (!live.initial.ok) throw Error(live.initial.result);
  const defaults = Object.fromEntries(live.initial.handlers
    .filter(h => ['exec','query'].includes(h.kind)).map(h => [h.id, h.args]));
  const actions = Object.entries({ ...defaults, ...args }).map(([name, input]) => ({
    name, input, funds: config.funds[name] ?? [],
  }));
  if (config.interval) actions.push({ name:'mock/advance_clock', input:{}, funds:[] });
  return {
    source, actions, sender: config.sender ?? 'alice',
    run(name, sender, input, funds) {
      if (name === 'mock/advance_clock') {
        advance(config.interval);
        return { ok:true, result:'Advanced by ' + config.interval + ' seconds.', trace:'One new block.' };
      }
      const { ok, result, state, trace } = live.run(name, sender, input, funds);
      // The router returns a Binary reply. Show the decoded transfer alongside
      // the original bytes so the reader can check the recipient and amount.
      if (id === 'swaprouter' && name === 'exec/swap' && ok) {
        try {
          const encoded = JSON.parse(result.replace(/^#swap\s+/, ''));
          const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
          const payout = JSON.parse(new TextDecoder().decode(bytes));
          return { ok, result:'#swap\n' + JSON.stringify(payout, null, 2), state, trace:result + '\n' + trace };
        } catch {
          // An edited contract may return arbitrary binary data.
        }
      }
      return { ok, result, state, trace };
    },
  };
}
