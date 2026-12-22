import assert from 'node:assert/strict';
import { join } from 'node:path';
import { bundleFiddle } from './bundle';
import collection from '../sg721-base/fiddle.json';
import lock from './fiddle.json';
import { stargate } from './mock';

const dir = import.meta.dir;
const read = (file: string) => Bun.file(join(dir, file)).text();
const source = await read('../sg721-base/src/Collection.cws');
const stake =
  (await read('bindings/src/lib.cws')) +
  '\n' +
  (await read('src/StakeLock.cws')).replace(/^import .*\n/, '');

const { session, page } = await bundleFiddle(dir);
const nft = session(source, collection);
assert(nft.initial.ok, nft.initial.result);
const send = (id: string, sender: string) =>
  nft.run(
    id,
    sender,
    collection.args[id as keyof typeof collection.args] ?? {},
    [],
  );
assert(send('exec/transfer_nft', 'bob').ok);
assert(!send('exec/transfer_nft', 'bob').ok);
assert.match(
  send('query/all_nft_info', 'bob').result,
  /"owner":"admin","approvals":\[\]/,
);
assert(send('exec/freeze_collection_info', 'alice').ok);
assert(!send('exec/update_collection_info', 'alice').ok);
const lab = session(stake, lock);
assert(lab.initial.ok, lab.initial.result);
assert(!lab.run('exec/disable_tokenization', 'bob', {}, []).ok);
assert(lab.run('exec/disable_tokenization', 'alice', {}, []).ok);
assert.match(lab.run('query/requested', 'alice', {}, []).result, /true/);
assert(!lab.run('exec/disable_tokenization', 'alice', {}, []).ok);
const rejected = session(stake.replace('/gaia.', '/bad.'), lock);
assert(!rejected.run('exec/disable_tokenization', 'alice', {}, []).ok);
assert.match(rejected.run('query/requested', 'alice', {}, []).result, /false/);
assert(
  !stargate(
    'contract0',
    '/gaia.liquid.v1beta1.MsgDisableTokenizeShares',
    'e30=',
  ),
);

for (const [folder, title, hint, text, config, action] of [
  [
    '../sg721-base',
    'SG721 token approvals',
    'Alice approved Bob for token 1. Transfer it as Bob, then run owner_of to see the new owner and the empty approval list. The mock factory skips contract and URL checks.',
    source,
    collection,
    'exec/transfer_nft',
  ],
  [
    '.',
    'Cosmos Hub share tokenization',
    'Alice controls this contract. Disable tokenization as Alice, then run requested. The mock checks the message bytes. It has no stake and changes no network settings.',
    stake,
    lock,
    'exec/disable_tokenization',
  ],
] as const) {
  await page(folder, title, hint, text, config, action);
}
