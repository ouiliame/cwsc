import assert from 'node:assert/strict';
import { join } from 'node:path';
import { bundleFiddle } from '../../cosmoshub/stake-lock/bundle';
import prediction from '../prediction/fiddle.json';
import drop from './fiddle.json';

const read = (path: string) => Bun.file(join(import.meta.dir, path)).text();
const source = await read('../prediction/src/Prediction.cws');
const stake =
  (await read('bindings/src/lib.cws')) +
  '\n' +
  (await read('src/Stakedrop.cws')).replace(/^import .*\n/, '');
const { session, advance, page } = await bundleFiddle(import.meta.dir, true);
const game = session(source, prediction);
assert(game.initial.ok, game.initial.result);
assert(
  game.run(
    'exec/bet_bear',
    'bob',
    { epoch: 1 },
    prediction.funds['exec/bet_bear'],
  ).ok,
);
advance(300);
assert(
  game.run(
    'exec/genesis_lock_round',
    'admin',
    prediction.args['exec/genesis_lock_round'],
    [],
  ).ok,
);
advance(300);
assert(
  game.run(
    'exec/execute_round',
    'admin',
    prediction.args['exec/execute_round'],
    [],
  ).ok,
);
assert.match(
  game.run('query/pending_claims', 'alice', { address: 'alice' }, []).result,
  /"total":"38"/,
);
const lab = session(stake, drop);
assert(lab.initial.ok, lab.initial.result);
const schedule = drop.args['exec/schedule'];
assert(!lab.run('exec/schedule', 'bob', schedule, []).ok);
assert(
  !lab.run('exec/schedule', 'alice', { ...schedule, amount: '801' }, []).ok,
);
assert.match(lab.run('query/last_end', 'alice', {}, []).result, / 0$/);
const ok = lab.run('exec/schedule', 'alice', schedule, []);
assert(ok.ok, ok.result);
assert.match(lab.run('query/last_end', 'bob', {}, []).result, /13080/);
assert(!lab.run('exec/schedule', 'alice', schedule, []).ok);
await page(
  '../prediction',
  'Chihuahua prediction rounds',
  'Alice predicted a price increase. Submit Bob’s opposite prediction, advance 300 seconds and run genesis_lock_round as admin. Advance once more and run execute_round as admin. Query pending_claims for Alice. All prices and balances are local fixtures.',
  source,
  prediction,
  'exec/bet_bear',
);
await page(
  '.',
  'Chihuahua staking rewards',
  'Schedule a distribution as Alice. The mock accepts 800 units from block 13000 to 13080. Query last_end to check the stored end height. No tokens change hands.',
  stake,
  drop,
  'exec/schedule',
);
