import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Chain } from '../../../../packages/engine';
import config from './fiddle.json';

const read = (path: string) => Bun.file(join(import.meta.dir, path)).text();
const source = await read('src/Prediction.cws');
const chain = new Chain({ chainId: 'mock-chihuahua' });
for (const actor of ['alice', 'bob'])
  chain.account(actor, [{ denom: 'uaaa', amount: '100' }]);
const init = chain.instantiate(
  'admin',
  chain.storeCode(source),
  config.args['instantiate/instantiate'],
);
assert(init.ok, init.error);
const address = init.address!;
function play(name: string, sender: string, expected = true) {
  const id = 'exec/' + name;
  const tx = chain.execute(
    sender,
    address,
    {
      [name]: config.args[id as keyof typeof config.args] ?? {},
    },
    config.funds[id as keyof typeof config.funds] ?? [],
  );
  assert.equal(tx.ok, expected, name + ': ' + tx.error);
}
play('genesis_start_round', 'admin');
play('bet_bull', 'alice');
play('bet_bear', 'bob');
chain.advanceBlock(300);
play('bet_bull', 'bob', false);
play('genesis_lock_round', 'admin');
chain.advanceBlock(300);
play('execute_round', 'admin');
const pin = { address, msg: { user_bets: { address: 'alice' } } };
const pending = { pending_claims: { address: 'alice' } };
assert.deepEqual(chain.query(address, pending).data, {
  epochs: [1],
  total: '38',
});
play('claim', 'alice');
play('claim', 'alice', false);
assert.deepEqual(chain.query(address, pending).data, {
  epochs: [],
  total: '0',
});
const log = chain.exportJSON();
const replay = Chain.importJSON(log);
assert.deepEqual(replay.contracts, chain.contracts);
assert.deepEqual(replay.accounts, chain.accounts);
assert.deepEqual(
  replay.transactions.map((t) => t.ok),
  chain.transactions.map((t) => t.ok),
);
const session = {
  version: 1,
  current: 0,
  selected: 0,
  files: [{ name: 'Prediction.cws', source }],
  chains: [{ name: 'Chihuahua mock rounds', mode: 'interpreter', log, pin }],
  licenses: [await read('LICENSE')],
};
const json = JSON.stringify(session, null, 2) + '\n';
const path = 'prediction.cwfiddle.json';
if (process.argv.includes('--write'))
  await Bun.write(join(import.meta.dir, path), json);
else assert.equal(await read(path), json);
console.log('Replayed mock settlement, payout and rejected second claim');
