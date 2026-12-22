import { session } from '../../../../../apps/web/src/components/fiddle/runtime.mjs';
import { current } from './mock-host.mjs';
import collector from '../src/FeeCollector.cws';
import limit from '../../transfer-limit/src/TransferLimit.cws';
import bindings from '../../transfer-limit/bindings/src/lib.cws';

const transfer = (amount) => ({
  from: 'alice',
  to: 'bob',
  amount: { denom: 'factory/issuer/pass', amount },
});
export const cases = [
  {
    title: 'Fee collector',
    source: collector,
    note: 'Local simulation. Alice can nominate Bob. Switch to Bob, replace the arguments with the string "accept_ownership" and run update_ownership again. Query ownership to see the result.',
    args: {
      'exec/update_ownership': { transfer_ownership: { new_owner: 'bob', expiry: null } },
      'query/ownership': {},
    },
    config: { args: {}, funds: {} },
  },
  {
    title: 'Transfer limit',
    source: limit.replace(/^import .*$/m, bindings),
    note: 'Mock MANTRA token factory. The mock bank sends privileged callbacks regardless of the selected sender. A blocking hook can reject a transfer. A tracking hook only records it. No coins move.',
    args: {
      'mock/block_before_send': transfer('10'),
      'mock/track_before_send': transfer('11'),
      'query/last_tracked': {},
      'query/allowed': { amount: '11' },
    },
    config: { args: { 'instantiate/instantiate': { limit: '10' } }, funds: {} },
  },
];
export function start(example, source = example.source) {
  const live = session(source, { creator: 'alice', sender: 'alice', ...example.config });
  const host = current;
  const address = host.contracts[0]?.address;
  return {
    initial: live.initial,
    run(id, sender, args, funds) {
      if (!id.startsWith('mock/')) return live.run(id, sender, args, funds);
      const name = id.slice(5);
      const tx = host.sudo(address, { [name]: args });
      return {
        ok: tx.ok,
        result: 'Mock bank · ' + name + '  ' + (tx.ok ? 'Success' : tx.error),
        state: JSON.stringify(host.state(address), null, 2),
        trace: tx.trace
          .map((step) => 'L' + step.span.line + '  ' + step.handler + '  ' + step.kind)
          .join('\n'),
      };
    },
  };
}
