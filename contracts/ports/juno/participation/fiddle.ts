import assert from 'node:assert/strict';
import { join } from 'node:path';
import { bundleFiddle } from '../../cosmoshub/stake-lock/bundle';
import config from './fiddle.json';
const read = (file: string) => Bun.file(join(import.meta.dir, file)).text();
const source =
  (await read('bindings/src/lib.cws')) +
  '\n' +
  (await read('src/Participation.cws')).replace(/^import .*\n/, '');
const { session, page } = await bundleFiddle(import.meta.dir);
const lab = session(source, config);
assert(lab.initial.ok, lab.initial.result);
assert.match(
  lab.run('query/voting_power', 'alice', { address: 'alice' }, []).result,
  /"7"/,
);
assert(!lab.run('exec/claim', 'bob', {}, []).ok);
const claim = lab.run('exec/claim', 'alice', {}, []);
assert(claim.ok, claim.result);
assert(!lab.run('exec/claim', 'alice', {}, []).ok);
assert.match(
  lab.run('query/claimed', 'alice', { address: 'alice' }, []).result,
  /true/,
);
const failed = session(source.replace('U128(1)', 'U128(2)'), config);
assert(!failed.run('exec/claim', 'alice', {}, []).ok);
assert.match(
  failed.run('query/claimed', 'alice', { address: 'alice' }, []).result,
  /false/,
);
await page(
  '.',
  'Juno participation tokens',
  'At mock block 40 Alice had seven units of voting power and Bob had none. Claim as Alice, then query claimed. The mock checks the mint request without issuing tokens.',
  source,
  config,
  'exec/claim',
);
